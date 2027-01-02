import type { Translation } from 'cortico/core/language.ts';
import type { CompanionText } from './index.ts';

const MAC = process.platform === 'darwin';

const ja: Translation<CompanionText> = {
  settings: {
    autoUpdate: { title: '更新を自動でダウンロードしてインストール' },
    telemetry: { title: '匿名の利用統計を送信', description: '回数、利用時間、設定を送信します。会話、Key、ファイルは送信しません。' },
    contextRing: { title: 'コンテキストリング' },
  },

  failure: {
    text: (n: number, status: number, reason: string, advice: string) => `モデルへのリクエストが ${n} 回続けて失敗しました。エラー${status ? ` ${status}` : ''}：${reason}。${advice}`,
    reasoningReplay: (n: number) => `モデルへのリクエストが ${n} 回続けて失敗しました。このサービスはツールを呼び出すたびに思考内容を送り返すよう求めていますが、Coopanion ではこのサービスに対してそれがオフになっています。開発者に報告してください：https://github.com/Pal-AI-Lab/Coopanion/issues`,
    advice: {
      key: '設定の「スタート」ページで API Key を確認してください。接続のテストもそこでできます。',
      model: '設定の「スタート」ページでモデル名を確認してください。接続のテストもそこでできます。',
      later: 'モデルのサービス側で問題が起きているか、リクエストが制限されています。しばらくしてからもう一度試してください。',
    },
    open: '設定を開く',
    ok: 'OK',
  },

  update: {
    downloading: (v: string) => `バージョン ${v} が出ました。バックグラウンドでダウンロードしていて、準備ができたらお知らせします。`,
    ready: (v: string) => `バージョン ${v} のダウンロードが終わりました。今すぐ再起動して更新しますか？あとにする場合は、次にアプリを終了するときにインストールされます。`,
    failed: (v: string, why: string) => `バージョン ${v} をダウンロードできませんでした：${why}。GitHub から自分でダウンロードできます。`,
    ok: 'OK', github: 'GitHub からダウンロード', install: '再起動して更新', later: 'あとで', gotIt: 'OK',
    trouble: 'うまくいかない？', githubByHand: 'GitHub から手動でダウンロード',
  },

  quit: 'アプリを終了',

  status: {
    read: '読み取り中', browse: '閲覧中', memory: '記憶', find: '探索中', search: '検索中', write: '書き込み中', edit: '編集中', append: '追記中',
    delete: '削除中', moveFile: '移動中', save: '保存中', screen: '画面を確認中', windows: '開いているウィンドウを確認中', rightClick: '右クリック中', doubleClick: 'ダブルクリック中', click: 'クリック中',
    move: 'マウスを移動中', drag: 'ドラッグ中', mouseDown: 'マウスボタンを押下中', mouseUp: 'マウスボタンを解放中', scroll: 'スクロール中', focus: 'ウィンドウを切り替え中', type: '入力中', key: 'キー入力中', wait: '待機中',
    alarmSet: 'アラームを設定中', alarmList: 'アラームを確認中', alarmCancel: 'アラームを取り消し中',
    quoted: (text: string) => `「${text}」`,
    minutesLater: (n: number) => `${n} 分後`,
  },

  scheme: {
    name: (figure: string, preset: string) => `${figure} ${preset}`,
    note: (figure: string, preset: string) => `ペットが ${figure} の「${preset}」に変わったときに適用`,
  },

  guide: {
    sources: [['Steam', 'steam'], ['YouTube', 'youtube'], ['Reddit', 'reddit'], ['X', 'x'], ['Instagram', 'instagram'], ['TikTok', 'tiktok'], ['GitHub', 'github'], ['友だち', 'friend'], ['その他', 'other'], ['ないしょ', 'skip']],
    hello: 'やっほー！ぼくは Coo。今日から画面のいちばん下に住むね、クー…',
    helloReply: 'こんにちは、Coo！',
    askName: 'なんて呼べばいい？',
    nameSend: 'そう呼んで',
    gotName: (name: string) => `${name}、覚えたよ！`,
    askSource: 'ぼくのこと、どこで知ったの？',
    sourceThanks: 'そっか、なるほどね、クー…',
    askPersona: 'ぼく、どんな子がいいと思う…？',
    dressHint: { text: '配色は 着せ替え で変えられるよ', dress: '着せ替え' },
    askRoam: 'ふだんは静かにしてるのと、元気に動き回るの、どっちがいい？クリックしてみて、どうするか見せるね。',
    roam: {
      off: { label: 'じっとする', level: '低', line: 'じゃあおとなしく立ってて、呼ばれたら動くね。' },
      calm: { label: 'ときどき歩く', level: '中', line: 'ときどき散歩して、あとはだいたいじっとしてるね。' },
      free: { label: 'よく歩く', level: '高', line: 'あちこち走り回るよ、クー…！' },
    },
    roamOk: 'これにする',
    roamDone: 'うん、こうするね。',
    wakeTitle: '反応モード',
    askWake: '反応モード：ぼくをつついたり、なでたり、持ち上げたりしたとき、いつ反応しようか？',
    wake: {
      none: { label: '静か', note: 'ふれあいは覚えておいて、話しかけたときにまとめて反応する' },
      poke: { label: '標準', note: 'つつかれたときだけ反応する' },
      all: { label: '積極的', note: 'すべてのふれあいに反応する' },
    },

    askVendor: (first: string) => `おしゃべりするには、まずモデルにつながないとね。どのサービスにする？迷ったら ${first} にしておけばいいよ。`,
    noService: 'おしゃべりするには、まずモデルにつながないとね。ぼくは拡張機能 Coo Pet Provider を使ってつなぐんだけど、まだ入ってないみたい。設定の「スタート」ページでインストールするか、ほかのモデルをつないでくれたら話せるよ。',
    vendorOk: 'これを使う',
    moreVendors: 'もっと見る…',
    pickModel: (model: string) => `デフォルトは ${model} だよ。安くて、画像も読めるんだ。別のモデルがいいなら、その名前に書き換えてね。`,
    modelOk: 'これを使う',
    askKey: (name: string) => `${name} の API Key をここに貼ってね。使った分だけ課金されるから、token の消費には気をつけてね。`,
    keySend: '接続',
    keyLink: (name: string) => `Key がまだない？${name} で取得`,
    keyLater: 'あとで',
    connecting: '接続中…',
    keyOk: (name: string, model: string) => `${name}${model ? `（${model}）` : ''} につながったよ！これで話せるね、クー…`,
    keyFail: (why: string) => `つながらなかった：${why}。Key が最後まで入ってるか、残高があるか確認して、もう一回貼ってみて。`,
    chatgptAsk: '下のボタンを押して、ブラウザで ChatGPT アカウントにサインインしてね。ぼくが話した分は ChatGPT プランの利用量に入るから、残りの枠に気をつけてね。',
    chatgptGo: 'ChatGPT で続ける',
    chatgptWaiting: 'ブラウザでサインインできたら戻ってきてね。ここで待ってるよ。',
    chatgptFail: (why: string) => `サインインできなかった：${why}。もう一回やってみる？`,
    keyAlready: (connection: string) => `もうモデルにつながってるね（${connection}）。手間いらず、クー…`,
    keySkipped: 'いいよ、入れてくれたら話し始めるね。あとでまた聞くね。',

    askModel: (name: string, mb: number) => `声を聞き取るには、音声認識モデル（${name}、約 ${mb} MB）をダウンロードしないといけないんだ。今ダウンロードする？`,
    download: 'ダウンロード',
    notNow: '今はしない',
    downloading: '音声モデルをダウンロードしてるよ、クー…',
    downloaded: 'できた！これで声が聞き取れるよ！',
    downloadFail: (why: string) => `ダウンロードできなかった：${why}。あとで設定の「音声入力」ページからもう一回試せるよ。`,
    modelLater: 'うん、あとで設定の「音声入力」ページからワンクリックでダウンロードできるよ。',
    talk: (hint: string) => `ぼくに話しかけるときは：${hint}。`,
    talkOff: '音声入力は今オフになってるよ。設定の「音声入力」ページでオンにできるからね。',
    talkType: 'ぼくにポインターを乗せて、横の吹き出しボタンをクリックすれば文字でも話せるよ。',
    gotIt: 'わかった',
    buttons: 'ぼくにポインターを乗せると、横にボタンがいくつか出てくるよ。右クリックしても同じボタンに、設定・一時停止・終了が加わるだけ。よく使うものを選んでね。あとから設定でも変えられるよ。',
    ok: 'うん',
    persona: 'ぼくの性格や話し方は、設定ウィンドウの「システムプロンプト」ページに書いてあるよ。変えたいときはそこで書き換えるか、ぼくに直接言ってくれれば自分で書き換えるね。',
    personaMark: 'システムプロンプト',
    personaOk: 'わかった',
    finish: MAC
      ? '準備できたよ！あとで設定を変えたいときは、メニューバーのぼくのアイコンをクリックしてね。'
      : process.platform === 'linux'
        ? '準備できたよ！あとで設定を変えたいときは、ぼくを右クリックしてメニューを開いてね。トレイにぼくのアイコンがあれば、そこをクリックしてもいいよ。'
        : '準備できたよ！あとで設定を変えたいときは、タスクバー右下のトレイにあるぼくのアイコンをクリックしてね。',
    finishMenu: '準備できたよ！あとで設定を変えたいときは、ぼくを右クリックしてメニューを開いてね。',
    manualLink: 'もっと知りたい？使い方を見る',
    go: 'はじめよう',
    dress: '先に着せ替えする',
    steps: ['言語を選ぶ', '呼び名を教える', 'ぼくの性格を選ぶ', 'ぼくの活発さを選ぶ', 'ぼくが応えるタイミングを選ぶ', 'モデルをつなぐ', '音声入力を設定する', 'よく使うボタンを選ぶ'],
    back: '戻る',
    next: '次へ',
    closed: 'うん、いったんここまでにしようか。また紹介を聞きたくなったら、設定を開いて「スタート」ページの「ガイド」をクリックしてね。',

    askFirst: 'まだモデルにつながってないんだ。API Key を入れてくれたら話せるよ。どのサービスにする？',
    askAgain: 'まだモデルにつながってないよ。API Key を入れてくれたらおしゃべりできるんだ。どのサービスにする？',
    askLater: 'あとで',
    noModel: 'まだモデルにつながってないよ。今つなぎに行く？',
    noModelGo: 'つなぎに行く',
    noModelLater: 'あとで',
  },

  steam: {
    disconnected: 'Steam に接続していません。',
    notRunning: 'Steam に接続できません。Steam が起動していません。',
    notLetIn: 'Steam が接続を受け付けませんでした。ログイン中のアカウントが Coopanion を持っていない可能性があります。',
    offline: 'Steam のサーバーに接続できません。ネットワークを確認してもう一度お試しください。',
    stalled: 'ダウンロードが 1 分間進んでいません。Steam が一時停止している可能性があります。',
    busy: 'Steam が混み合っています。しばらくしてからもう一度お試しください。',
    gone: 'このアイテムはもうワークショップにありません。',
    denied: 'このアカウントではこの操作を Steam が許可していません。',
    full: 'プレビュー画像が大きすぎるか、Steam クラウドの容量が足りません。',
    disk: 'ディスクの空き容量が足りません。',
    refused: (code: number) => `Steam がこの操作を完了できませんでした（エラー ${code}）。`,
  },
};

export default ja;
