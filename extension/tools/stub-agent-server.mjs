#!/usr/bin/env node
/*
 * Zero-dependency stub of the Coopanion local browser channel.
 *
 * It implements just enough WebSocket (RFC 6455) and the JSON protocol in
 * docs/local-channel.md to exercise the extension end to end:
 *   hello -> ready
 *   ask   -> delta* -> done
 *   cancel, ping/pong
 *
 * It has no model and never touches the network. Run:
 *   node tools/stub-agent-server.mjs
 * Default: ws://127.0.0.1:17789/coopanion/browser
 */
import http from 'node:http';
import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

const HOST = '127.0.0.1';
const PORT = Number(argValue('--port', '17789'));
const PATH = argValue('--path', '/coopanion/browser');
const DELAY = Math.max(0, Number(argValue('--delay', '45')) || 45);
const CAPTURE_WAIT_MS = 1500;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* WebSocket framing                                                   */
/* ------------------------------------------------------------------ */

function encodeFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x80 | opcode, data.length]);
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  return Buffer.concat([header, data]);
}

function parseFrame(buffer) {
  if (buffer.length < 2) return null;
  const first = buffer[0];
  const second = buffer[1];
  const fin = (first & 0x80) !== 0;
  const opcode = first & 0x0f;
  const masked = (second & 0x80) !== 0;
  let length = second & 0x7f;
  let offset = 2;

  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    const big = buffer.readBigUInt64BE(2);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('frame too large');
    length = Number(big);
    offset = 10;
  }

  let mask = null;
  if (masked) {
    if (buffer.length < offset + 4) return null;
    mask = buffer.subarray(offset, offset + 4);
    offset += 4;
  }
  if (buffer.length < offset + length) return null;

  const payload = Buffer.from(buffer.subarray(offset, offset + length));
  if (mask) {
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
  }
  return { fin, opcode, payload, consumed: offset + length };
}

function acceptKey(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

function log(...args) {
  console.log('[stub]', new Date().toLocaleTimeString('zh-CN'), ...args);
}

/* ------------------------------------------------------------------ */
/* One client connection                                               */
/* ------------------------------------------------------------------ */

function handleClient(socket, request) {
  const timers = new Map();
  const cancelled = new Set();
  /** Page asks waiting for a screenshot: id -> { payload, timer }. */
  const captures = new Map();
  /** The one image header waiting for its binary frame: id -> { mime, bytes }. */
  const imageHeaders = new Map();
  let closed = false;
  let buffer = Buffer.alloc(0);
  let fragments = [];
  let fragmentOpcode = 0;

  const sendFrame = (opcode, payload) => {
    if (closed) return;
    try {
      socket.write(encodeFrame(opcode, payload));
    } catch (err) {
      // Socket is gone.
    }
  };
  const sendJson = (message) => sendFrame(0x1, JSON.stringify(message));
  const close = (code, reason) => {
    if (closed) return;
    closed = true;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    try {
      const payload = Buffer.alloc(2 + Buffer.byteLength(reason || ''));
      payload.writeUInt16BE(code || 1000, 0);
      payload.write(reason || '', 2, 'utf8');
      socket.write(encodeFrame(0x8, payload));
    } catch (err) {
      // ignore
    }
    socket.end();
  };

  function replyText(payload) {
    const action = String(payload.action || 'ask');
    const selection = String(payload.selection || '');
    const title = payload.page && payload.page.title ? String(payload.page.title) : '（无标题）';
    const url = payload.page && payload.page.url ? String(payload.page.url) : '（无 URL）';
    const question = String(payload.question || '');
    const selected = selection.length > 220 ? selection.slice(0, 220) + '…' : selection;
    const lines = [
      '[本地 Stub] 收到一条 ' + action + ' 请求，库...',
      '',
      '页面：' + title,
      'URL：' + url
    ];
    if (selected) {
      lines.push('', '选中的 ' + selection.length + ' 字：');
      lines.push('> ' + selected.replace(/\n/g, '\n> '));
    } else {
      lines.push('', '这次没有选中文字。');
    }
    if (question) lines.push('', '问题：' + question);
    if (payload.imageBytes) lines.push('', '收到截图：' + payload.imageBytes + ' 字节。');
    lines.push('', '这条回复来自 tools/stub-agent-server.mjs，只用于验证扩展的本地 WebSocket 链路。真实回答应由 Coopanion 桌面端 agent 生成。');
    return lines.join('\n');
  }

  function startStream(payload) {
    const id = String(payload.id || '');
    if (!id) {
      sendJson({ type: 'error', id: '', message: 'ask 缺少 id' });
      return;
    }
    if (timers.has(id)) {
      sendJson({ type: 'error', id, message: '同一个 id 已经在生成中' });
      return;
    }
    if (cancelled.has(id)) {
      cancelled.delete(id);
      sendJson({ type: 'done', id, reason: 'cancelled' });
      return;
    }
    const text = replyText(payload);
    const chars = Array.from(text);
    let index = 0;
    log('ask', id.slice(0, 18), 'action=' + String(payload.action || 'ask'), 'selection=' + String(payload.selection || '').length, 'question=' + String(payload.question || '').length);
    const tick = () => {
      if (closed) return;
      if (cancelled.has(id)) {
        timers.delete(id);
        cancelled.delete(id);
        sendJson({ type: 'done', id, reason: 'cancelled' });
        return;
      }
      if (index >= chars.length) {
        timers.delete(id);
        sendJson({ type: 'done', id, reason: 'stop' });
        return;
      }
      const chunk = chars.slice(index, index + 18).join('');
      index += 18;
      sendJson({ type: 'delta', id, text: chunk });
      timers.set(id, setTimeout(tick, DELAY));
    };
    timers.set(id, setTimeout(tick, DELAY));
  }

  function streamReply(payload) {
    if (String(payload.action || '') === 'page') {
      const id = String(payload.id || '');
      if (!id) {
        sendJson({ type: 'error', id: '', message: 'ask 缺少 id' });
        return;
      }
      const timer = setTimeout(() => {
        captures.delete(id);
        startStream(payload);
      }, CAPTURE_WAIT_MS);
      captures.set(id, { payload: payload, timer: timer });
      sendJson({ type: 'capture', id: id, mode: 'viewport' });
      log('capture', id.slice(0, 18));
      return;
    }
    startStream(payload);
  }

  function handleBinary(payload) {
    const id = imageHeaders.keys().next().value;
    if (!id) {
      log('binary frame with no image header ignored');
      return;
    }
    const header = imageHeaders.get(id);
    imageHeaders.delete(id);
    if (payload.length !== header.bytes) {
      sendJson({ type: 'error', id: id, message: 'image 长度与 bytes 不符', code: 'bad_request' });
      return;
    }
    log('image', id.slice(0, 18), header.mime, payload.length);
    const capture = captures.get(id);
    if (!capture) return;
    clearTimeout(capture.timer);
    captures.delete(id);
    capture.payload.imageBytes = payload.length;
    startStream(capture.payload);
  }

  function handleText(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch (err) {
      sendJson({ type: 'error', id: '', message: 'JSON 解析失败' });
      return;
    }
    if (!message || typeof message !== 'object') return;
    switch (message.type) {
      case 'hello':
        log('hello', message.client && message.client.name, 'protocol=' + message.protocol);
        sendJson({
          type: 'ready',
          protocol: 1,
          agent: { name: 'Coopanion Stub', version: '0.1.0' }
        });
        break;
      case 'ask':
        streamReply(message);
        break;
      case 'image': {
        const id = String(message.id || '');
        const mime = String(message.mime || '');
        const bytes = Number(message.bytes);
        if (!id || (mime !== 'image/jpeg' && mime !== 'image/png') || !Number.isSafeInteger(bytes) || bytes <= 0) {
          sendJson({ type: 'error', id: id, message: 'image 头格式不正确', code: 'bad_request' });
          break;
        }
        if (bytes > MAX_IMAGE_BYTES) {
          const capture = captures.get(id);
          if (capture) {
            clearTimeout(capture.timer);
            captures.delete(id);
          }
          sendJson({ type: 'error', id: id, message: '截图超过 4 MiB', code: 'image_too_large' });
          break;
        }
        imageHeaders.set(id, { mime: mime, bytes: bytes });
        log('image header', id.slice(0, 18), mime, bytes);
        break;
      }
      case 'act': {
        const id = String(message.id || '');
        const steps = Array.isArray(message.steps) ? message.steps : [];
        log('act', id.slice(0, 18), 'steps=' + steps.length);
        sendJson({
          type: 'act_result',
          id: id,
          ok: true,
          steps: steps.map((step, index) => ({
            index: index,
            ok: true,
            note: 'stub 执行了 ' + String(step && step.type ? step.type : 'step')
          }))
        });
        break;
      }
      case 'cancel': {
        const id = String(message.id || '');
        cancelled.add(id);
        const capture = captures.get(id);
        if (capture) {
          clearTimeout(capture.timer);
          captures.delete(id);
          sendJson({ type: 'done', id: id, reason: 'cancelled' });
        }
        log('cancel', id.slice(0, 18));
        break;
      }
      case 'ping':
        sendJson({ type: 'pong', at: message.at || Date.now() });
        break;
      default:
        break;
    }
  }

  function handleFrame(frame) {
    if (frame.opcode === 0x8) {
      close(1000, 'bye');
      return;
    }
    if (frame.opcode === 0x9) {
      sendFrame(0xA, frame.payload);
      return;
    }
    if (frame.opcode === 0xA) return;

    if (frame.opcode === 0x1 || frame.opcode === 0x2) {
      if (frame.fin) {
        if (frame.opcode === 0x1) handleText(frame.payload.toString('utf8'));
        else handleBinary(frame.payload);
        return;
      }
      fragments = [frame.payload];
      fragmentOpcode = frame.opcode;
      return;
    }
    if (frame.opcode === 0x0) {
      fragments.push(frame.payload);
      if (frame.fin) {
        const payload = Buffer.concat(fragments);
        fragments = [];
        if (fragmentOpcode === 0x1) handleText(payload.toString('utf8'));
        else if (fragmentOpcode === 0x2) handleBinary(payload);
      }
    }
  }

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      let frame;
      try {
        frame = parseFrame(buffer);
      } catch (err) {
        close(1002, 'bad frame');
        return;
      }
      if (!frame) break;
      buffer = buffer.subarray(frame.consumed);
      handleFrame(frame);
    }
  });

  socket.on('close', () => {
    closed = true;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    for (const capture of captures.values()) clearTimeout(capture.timer);
    captures.clear();
    imageHeaders.clear();
  });
  socket.on('error', () => {
    closed = true;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    for (const capture of captures.values()) clearTimeout(capture.timer);
    captures.clear();
    imageHeaders.clear();
  });

  log('client connected');
}

/* ------------------------------------------------------------------ */
/* HTTP upgrade                                                        */
/* ------------------------------------------------------------------ */

const server = http.createServer((req, res) => {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Coopanion stub: use ws://' + HOST + ':' + PORT + PATH + '\n');
});

server.on('upgrade', (req, socket, head) => {
  const pathname = String(req.url || '').split('?')[0];
  const key = req.headers['sec-websocket-key'];
  if (pathname !== PATH || !key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    'Sec-WebSocket-Accept: ' + acceptKey(key),
    '\r\n'
  ];
  socket.write(headers.join('\r\n'));
  if (head && head.length) socket.unshift(head);
  handleClient(socket, req);
});

server.listen(PORT, HOST, () => {
  log('listening ws://' + HOST + ':' + PORT + PATH);
  log('this stub has no model; it only verifies the extension WebSocket path');
});

process.on('SIGINT', () => {
  log('shutting down');
  server.close(() => process.exit(0));
});
