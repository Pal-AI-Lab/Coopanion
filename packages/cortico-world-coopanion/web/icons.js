/**
 * Every icon of the app, on a 24 × 24 grid. SHAPES are the settings window's (console/base/ui/icons.ts draws them);
 * ICONS are the pet pages'.
 */
export const SHAPES = {
  terminal: [
    ['path', { d: 'm4 17 6-6-6-6' }],
    ['path', { d: 'M12 19h8' }],
  ],
  message: [['path', { d: 'M6 4.5h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-4.5 3.5v-3.5H6a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Z' }]],
  activity: [
    ['path', { d: 'M3 12h4l2-7 4 14 2-7h6' }],
  ],
  chart: [
    ['path', { d: 'M4 19V9' }],
    ['path', { d: 'M10 19V5' }],
    ['path', { d: 'M16 19v-7' }],
    ['path', { d: 'M22 19H2' }],
  ],
  boxes: [
    ['path', { d: 'm12 3 8.5 4.8-8.5 4.8-8.5-4.8Z' }],
    ['path', { d: 'm3.5 12 8.5 4.8 8.5-4.8' }],
    ['path', { d: 'm3.5 16.2 8.5 4.8 8.5-4.8' }],
  ],
  bot: [
    ['rect', { x: '5', y: '7', width: '14', height: '12', rx: '3' }],
    ['path', { d: 'M12 3v4' }],
    ['circle', { cx: '9', cy: '13', r: '1' }],
    ['circle', { cx: '15', cy: '13', r: '1' }],
  ],
  // eight flat teeth around a hub, cut deep enough to show at 14px
  settings: [
    ['circle', { cx: '12', cy: '12', r: '3' }],
    ['path', { d: 'M21.55 11.06L21.55 12.94L18.89 14.09L18.35 15.39L19.42 18.09L18.09 19.42L15.39 18.35L14.09 18.89L12.94 21.55L11.06 21.55L9.91 18.89L8.61 18.35L5.91 19.42L4.58 18.09L5.65 15.39L5.11 14.09L2.45 12.94L2.45 11.06L5.11 9.91L5.65 8.61L4.58 5.91L5.91 4.58L8.61 5.65L9.91 5.11L11.06 2.45L12.94 2.45L14.09 5.11L15.39 5.65L18.09 4.58L19.42 5.91L18.35 8.61L18.89 9.91Z' }],
  ],
  play: [['path', { d: 'm8 5 11 7-11 7V5Z' }]],
  // Drawn half a unit low so the glyph, open at the top, is centred in its box.
  power: [
    ['path', { d: 'M12 3.5v8' }],
    ['path', { d: 'M17.7 6.8a8 8 0 1 1-11.4 0' }],
  ],
  pause: [['path', { d: 'M9 5.5v13M15 5.5v13' }]],
  image: [
    ['rect', { x: '3', y: '4', width: '18', height: '16', rx: '3' }],
    ['circle', { cx: '9', cy: '10', r: '2' }],
    ['path', { d: 'm21 15-4-4L5 20' }],
  ],
  shirt: [['path', { d: 'M8.5 3.5 4 6l-1.5 4.5L6 12v8.5h12V12l3.5-1.5L20 6l-4.5-2.5a3.5 3.5 0 0 1-7 0Z' }]],
  'folder-open': [
    ['path', { d: 'M3 6h6l2 2h10' }],
    ['path', { d: 'M3 6v13h15l3-8H6l-3 8' }],
  ],
  download: [
    ['path', { d: 'M12 3v12' }],
    ['path', { d: 'm7 10 5 5 5-5' }],
    ['path', { d: 'M5 21h14' }],
  ],
  upload: [
    ['path', { d: 'M12 15V3' }],
    ['path', { d: 'm7 8 5-5 5 5' }],
    ['path', { d: 'M5 21h14' }],
  ],
  cpu: [
    ['rect', { x: '5', y: '5', width: '14', height: '14', rx: '2' }],
    ['rect', { x: '9', y: '9', width: '6', height: '6', rx: '1' }],
    ['path', { d: 'M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3' }],
  ],
  text: [
    ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }],
    ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }],
    ['path', { d: 'M10 9H8M16 13H8M16 17H8' }],
  ],
  eye: [
    ['path', { d: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z' }],
    ['circle', { cx: '12', cy: '12', r: '3' }],
  ],
  'eye-off': [
    ['path', { d: 'M3 3l18 18' }],
    ['path', { d: 'M10.4 6.1A11 11 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3 3.6' }],
    ['path', { d: 'M6.7 7.3C3.7 9.1 2 12 2 12s3.5 6 10 6c1.6 0 3-.4 4.2-.9' }],
    ['path', { d: 'M9.9 9.9a3 3 0 0 0 4.2 4.2' }],
  ],
  pencil: [
    ['path', { d: 'M4 20h4.2L19.4 8.8a2.3 2.3 0 0 0-3.2-3.2L5 16.8V20Z' }],
    ['path', { d: 'm12.6 6.5 4.9 4.9' }],
  ],
  refresh: [
    ['path', { d: 'M21 12a9 9 0 1 1-2.6-6.4' }],
    ['path', { d: 'M21 3v6h-6' }],
  ],
  trash: [
    ['path', { d: 'M4 6h16' }],
    ['path', { d: 'M9.5 6V4h5v2' }],
    ['path', { d: 'M6.5 6v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2V6' }],
    ['path', { d: 'M10 10v6' }],
    ['path', { d: 'M14 10v6' }],
  ],
  'vote-up': [['path', { d: 'M12 6.5 19 17.5H5Z' }]],
  'vote-down': [['path', { d: 'M12 17.5 5 6.5h14Z' }]],
  close: [
    ['path', { d: 'M18 6 6 18' }],
    ['path', { d: 'm6 6 12 12' }],
  ],
  package: [
    ['path', { d: 'm7.5 4.3 9 5.1' }],
    ['path', { d: 'M21 8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z' }],
    ['path', { d: 'm3.3 7 8.7 5 8.7-5' }],
    ['path', { d: 'M12 22V12' }],
  ],
  code: [
    ['path', { d: 'm16 18 6-6-6-6' }],
    ['path', { d: 'm8 6-6 6 6 6' }],
  ],
  home: [
    ['path', { d: 'M3 10.5 12 3l9 7.5' }],
    ['path', { d: 'M5 9.5V21h14V9.5' }],
    ['path', { d: 'M10 21v-6h4v6' }],
  ],
  alert: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'M12 8v4' }],
    ['path', { d: 'M12 16h.01' }],
  ],
  info: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'M12 8h.01M12 12v4' }],
  ],
  cortico: [
    ['path', { d: 'M17.8 5.1A9 9 0 1 0 17.8 18.9', style: 'stroke-width: 2.6' }],
    ['circle', { cx: '10.4', cy: '10.8', r: '2.1', fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: '15.8', cy: '10.8', r: '2.1', fill: 'currentColor', stroke: 'none' }],
  ],
  copy: [
    ['rect', { x: '9', y: '9', width: '11', height: '11', rx: '2' }],
    ['path', { d: 'M5 15V5a2 2 0 0 1 2-2h10' }],
  ],
  reply: [
    ['path', { d: 'm9 17-5-5 5-5' }],
    ['path', { d: 'M20 18v-2a4 4 0 0 0-4-4H4' }],
  ],
  'square-code': [
    ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }],
    ['path', { d: 'm10 9-3 3 3 3' }],
    ['path', { d: 'm14 15 3-3-3-3' }],
  ],
  'shield-check': [
    ['path', { d: 'M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6Z' }],
    ['path', { d: 'm8.8 12 2.2 2.2 4.3-4.4' }],
  ],
  compass: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'm15.5 8.5-2 5-5 2 2-5 5-2Z' }],
  ],
  grid: [
    ['rect', { x: '4', y: '4', width: '7', height: '7', rx: '1.5' }],
    ['rect', { x: '13', y: '4', width: '7', height: '7', rx: '1.5' }],
    ['rect', { x: '4', y: '13', width: '7', height: '7', rx: '1.5' }],
    ['rect', { x: '13', y: '13', width: '7', height: '7', rx: '1.5' }],
  ],
  trophy: [
    ['path', { d: 'M8 4h8v5a4 4 0 0 1-8 0V4Z' }],
    ['path', { d: 'M8 6H5a3 3 0 0 0 3 3' }],
    ['path', { d: 'M16 6h3a3 3 0 0 1-3 3' }],
    ['path', { d: 'M12 13v4' }],
    ['path', { d: 'M8.5 20h7' }],
  ],
  list: [
    ['path', { d: 'M9 6h11' }],
    ['path', { d: 'M9 12h11' }],
    ['path', { d: 'M9 18h11' }],
    ['path', { d: 'M4.5 6h.01' }],
    ['path', { d: 'M4.5 12h.01' }],
    ['path', { d: 'M4.5 18h.01' }],
  ],
  gamepad: [
    ['path', { d: 'M7 8h10a4 4 0 0 1 3.9 4.9l-.8 3.4a2.3 2.3 0 0 1-4 .9L14.5 15h-5l-1.6 2.2a2.3 2.3 0 0 1-4-.9l-.8-3.4A4 4 0 0 1 7 8Z' }],
    ['path', { d: 'M8 11v3' }],
    ['path', { d: 'M6.5 12.5h3' }],
    ['path', { d: 'M15.5 12h.01' }],
    ['path', { d: 'M17.5 13.5h.01' }],
  ],
  heart: [
    ['path', { d: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z' }],
  ],
  mic: [
    ['rect', { x: '9', y: '3', width: '6', height: '11', rx: '3' }],
    ['path', { d: 'M5.5 11a6.5 6.5 0 0 0 13 0' }],
    ['path', { d: 'M12 17.5V21' }],
  ],
  palette: [
    ['path', { d: 'M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.7 0-1 .8-1.6 1.8-1.6H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8Z' }],
    ['path', { d: 'M7.5 11h.01' }],
    ['path', { d: 'M10 7.5h.01' }],
    ['path', { d: 'M14.5 7.5h.01' }],
  ],
  cart: [
    ['circle', { cx: '8', cy: '21', r: '1' }],
    ['circle', { cx: '19', cy: '21', r: '1' }],
    ['path', { d: 'M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12' }],
  ],
  sparkles: [
    ['path', { d: 'M11 3.5 12.7 8.3 17.5 10 12.7 11.7 11 16.5 9.3 11.7 4.5 10 9.3 8.3Z', fill: 'currentColor' }],
    ['path', { d: 'M18 14.5 18.8 16.7 21 17.5 18.8 18.3 18 20.5 17.2 18.3 15 17.5 17.2 16.7Z', fill: 'currentColor' }],
  ],
  // Platform marks for the operating systems a package runs on: Windows drawn here, Apple and Tux from Simple Icons (CC0).
  // All three stand on y 23, so their bottoms line up, and grow up from it to look the same size: the solid Windows
  // panes 19 high, Tux 20.2, the Apple (its leaf and bite take some of it away) 23. Apple and Tux, drawn a full 24
  // high, are scaled about their bottom centre.
  windows: [['path', { d: 'M2.5 4h9v9h-9zM12.5 4h9v9h-9zM2.5 14h9v9h-9zM12.5 14h9v9h-9z', fill: 'currentColor', stroke: 'none' }]],
  apple: [['path', { d: 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701', fill: 'currentColor', stroke: 'none', transform: 'translate(12 23) scale(.9583) translate(-12 -24)' }]],
  linux: [['path', { d: 'M12.504 0c-.155 0-.315.008-.48.021-4.226.333-3.105 4.807-3.17 6.298-.076 1.092-.3 1.953-1.05 3.02-.885 1.051-2.127 2.75-2.716 4.521-.278.832-.41 1.684-.287 2.489a.424.424 0 00-.11.135c-.26.268-.45.6-.663.839-.199.199-.485.267-.797.4-.313.136-.658.269-.864.68-.09.189-.136.394-.132.602 0 .199.027.4.055.536.058.399.116.728.04.97-.249.68-.28 1.145-.106 1.484.174.334.535.47.94.601.81.2 1.91.135 2.774.6.926.466 1.866.67 2.616.47.526-.116.97-.464 1.208-.946.587-.003 1.23-.269 2.26-.334.699-.058 1.574.267 2.577.2.025.134.063.198.114.333l.003.003c.391.778 1.113 1.132 1.884 1.071.771-.06 1.592-.536 2.257-1.306.631-.765 1.683-1.084 2.378-1.503.348-.199.629-.469.649-.853.023-.4-.2-.811-.714-1.376v-.097l-.003-.003c-.17-.2-.25-.535-.338-.926-.085-.401-.182-.786-.492-1.046h-.003c-.059-.054-.123-.067-.188-.135a.357.357 0 00-.19-.064c.431-1.278.264-2.55-.173-3.694-.533-1.41-1.465-2.638-2.175-3.483-.796-1.005-1.576-1.957-1.56-3.368.026-2.152.236-6.133-3.544-6.139zm.529 3.405h.013c.213 0 .396.062.584.198.19.135.33.332.438.533.105.259.158.459.166.724 0-.02.006-.04.006-.06v.105a.086.086 0 01-.004-.021l-.004-.024a1.807 1.807 0 01-.15.706.953.953 0 01-.213.335.71.71 0 00-.088-.042c-.104-.045-.198-.064-.284-.133a1.312 1.312 0 00-.22-.066c.05-.06.146-.133.183-.198.053-.128.082-.264.088-.402v-.02a1.21 1.21 0 00-.061-.4c-.045-.134-.101-.2-.183-.333-.084-.066-.167-.132-.267-.132h-.016c-.093 0-.176.03-.262.132a.8.8 0 00-.205.334 1.18 1.18 0 00-.09.4v.019c.002.089.008.179.02.267-.193-.067-.438-.135-.607-.202a1.635 1.635 0 01-.018-.2v-.02a1.772 1.772 0 01.15-.768c.082-.22.232-.406.43-.533a.985.985 0 01.594-.2zm-2.962.059h.036c.142 0 .27.048.399.135.146.129.264.288.344.465.09.199.14.4.153.667v.004c.007.134.006.2-.002.266v.08c-.03.007-.056.018-.083.024-.152.055-.274.135-.393.2.012-.09.013-.18.003-.267v-.015c-.012-.133-.04-.2-.082-.333a.613.613 0 00-.166-.267.248.248 0 00-.183-.064h-.021c-.071.006-.13.04-.186.132a.552.552 0 00-.12.27.944.944 0 00-.023.33v.015c.012.135.037.2.08.334.046.134.098.2.166.268.01.009.02.018.034.024-.07.057-.117.07-.176.136a.304.304 0 01-.131.068 2.62 2.62 0 01-.275-.402 1.772 1.772 0 01-.155-.667 1.759 1.759 0 01.08-.668 1.43 1.43 0 01.283-.535c.128-.133.26-.2.418-.2zm1.37 1.706c.332 0 .733.065 1.216.399.293.2.523.269 1.052.468h.003c.255.136.405.266.478.399v-.131a.571.571 0 01.016.47c-.123.31-.516.643-1.063.842v.002c-.268.135-.501.333-.775.465-.276.135-.588.292-1.012.267a1.139 1.139 0 01-.448-.067 3.566 3.566 0 01-.322-.198c-.195-.135-.363-.332-.612-.465v-.005h-.005c-.4-.246-.616-.512-.686-.71-.07-.268-.005-.47.193-.6.224-.135.38-.271.483-.336.104-.074.143-.102.176-.131h.002v-.003c.169-.202.436-.47.839-.601.139-.036.294-.065.466-.065zm2.8 2.142c.358 1.417 1.196 3.475 1.735 4.473.286.534.855 1.659 1.102 3.024.156-.005.33.018.513.064.646-1.671-.546-3.467-1.089-3.966-.22-.2-.232-.335-.123-.335.59.534 1.365 1.572 1.646 2.757.13.535.16 1.104.021 1.67.067.028.135.06.205.067 1.032.534 1.413.938 1.23 1.537v-.043c-.06-.003-.12 0-.18 0h-.016c.151-.467-.182-.825-1.065-1.224-.915-.4-1.646-.336-1.77.465-.008.043-.013.066-.018.135-.068.023-.139.053-.209.064-.43.268-.662.669-.793 1.187-.13.533-.17 1.156-.205 1.869v.003c-.02.334-.17.838-.319 1.35-1.5 1.072-3.58 1.538-5.348.334a2.645 2.645 0 00-.402-.533 1.45 1.45 0 00-.275-.333c.182 0 .338-.03.465-.067a.615.615 0 00.314-.334c.108-.267 0-.697-.345-1.163-.345-.467-.931-.995-1.788-1.521-.63-.4-.986-.87-1.15-1.396-.165-.534-.143-1.085-.015-1.645.245-1.07.873-2.11 1.274-2.763.107-.065.037.135-.408.974-.396.751-1.14 2.497-.122 3.854a8.123 8.123 0 01.647-2.876c.564-1.278 1.743-3.504 1.836-5.268.048.036.217.135.289.202.218.133.38.333.59.465.21.201.477.335.876.335.039.003.075.006.11.006.412 0 .73-.134.997-.268.29-.134.52-.334.74-.4h.005c.467-.135.835-.402 1.044-.7zm2.185 8.958c.037.6.343 1.245.882 1.377.588.134 1.434-.333 1.791-.765l.211-.01c.315-.007.577.01.847.268l.003.003c.208.199.305.53.391.876.085.4.154.78.409 1.066.486.527.645.906.636 1.14l.003-.007v.018l-.003-.012c-.015.262-.185.396-.498.595-.63.401-1.746.712-2.457 1.57-.618.737-1.37 1.14-2.036 1.191-.664.053-1.237-.2-1.574-.898l-.005-.003c-.21-.4-.12-1.025.056-1.69.176-.668.428-1.344.463-1.897.037-.714.076-1.335.195-1.814.12-.465.308-.797.641-.984l.045-.022zm-10.814.049h.01c.053 0 .105.005.157.014.376.055.706.333 1.023.752l.91 1.664.003.003c.243.533.754 1.064 1.189 1.637.434.598.77 1.131.729 1.57v.006c-.057.744-.48 1.148-1.125 1.294-.645.135-1.52.002-2.395-.464-.968-.536-2.118-.469-2.857-.602-.369-.066-.61-.2-.723-.4-.11-.2-.113-.602.123-1.23v-.004l.002-.003c.117-.334.03-.752-.027-1.118-.055-.401-.083-.71.043-.94.16-.334.396-.4.69-.533.294-.135.64-.202.915-.47h.002v-.002c.256-.268.445-.601.668-.838.19-.201.38-.336.663-.336zm7.159-9.074c-.435.201-.945.535-1.488.535-.542 0-.97-.267-1.28-.466-.154-.134-.28-.268-.373-.335-.164-.134-.144-.333-.074-.333.109.016.129.134.199.2.096.066.215.2.36.333.292.2.68.467 1.167.467.485 0 1.053-.267 1.398-.466.195-.135.445-.334.648-.467.156-.136.149-.267.279-.267.128.016.034.134-.147.332a8.097 8.097 0 01-.69.468zm-1.082-1.583V5.64c-.006-.02.013-.042.029-.05.074-.043.18-.027.26.004.063 0 .16.067.15.135-.006.049-.085.066-.135.066-.055 0-.092-.043-.141-.068-.052-.018-.146-.008-.163-.065zm-.551 0c-.02.058-.113.049-.166.066-.047.025-.086.068-.14.068-.05 0-.13-.02-.136-.068-.01-.066.088-.133.15-.133.08-.031.184-.047.259-.005.019.009.036.03.03.05v.02h.003z', fill: 'currentColor', stroke: 'none', transform: 'translate(12 23) scale(.8417) translate(-12 -24)' }]],
  github: [['path', { d: 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12', fill: 'currentColor', stroke: 'none' }]],
  // Cortico's names for what its panels ask `ui.icon` for
  console: [
    ['path', { d: 'm4 17 6-6-6-6' }],
    ['path', { d: 'M12 19h8' }],
  ],
  wrench: [['path', { d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z' }]],
  zap: [['path', { d: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z' }]],
  'arrow-left': [
    ['path', { d: 'M19 12H5' }],
    ['path', { d: 'm11 6-6 6 6 6' }],
  ],
  clock: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'M12 7v5l3.5 2' }],
  ],
  search: [
    ['circle', { cx: '11', cy: '11', r: '7' }],
    ['path', { d: 'm20.5 20.5-4.5-4.5' }],
  ],
  'file-plus': [
    ['path', { d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z' }],
    ['path', { d: 'M14 3v5h5M12 12v5M9.5 14.5h5' }],
  ],
  // installed on another device
  'monitor-check': [
    ['rect', { x: '3', y: '4', width: '18', height: '12', rx: '2' }],
    ['path', { d: 'M8 20h8M12 16v4M8.8 10.1l2.2 2.2 4.2-4.3' }],
  ],
  swap: [['path', { d: 'M4 8h15l-4-4M20 16H5l4 4' }]],
  monitor: [
    ['rect', { x: '3', y: '4', width: '18', height: '12', rx: '2' }],
    ['path', { d: 'M8 20h8' }],
    ['path', { d: 'M12 16v4' }],
  ],
  sliders: [
    ['path', { d: 'M4 7h10' }],
    ['path', { d: 'M18 7h2' }],
    ['circle', { cx: '16', cy: '7', r: '2' }],
    ['path', { d: 'M4 17h3' }],
    ['path', { d: 'M11 17h9' }],
    ['circle', { cx: '9', cy: '17', r: '2' }],
  ],
  globe: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'M3 12h18' }],
    ['path', { d: 'M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18' }],
  ],
  check: [['path', { d: 'm5 12.5 4.5 4.5L19 7.5' }]],
  tap: [
    ['circle', { cx: '12', cy: '12', r: '2.5', fill: 'currentColor' }],
    ['circle', { cx: '12', cy: '12', r: '7.5' }],
  ],
  footprints: [
    ['path', { d: 'M4 16v-2.38C4 11.5 3 10.5 3 8c0-2.72 1.5-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z' }],
    ['path', { d: 'M20 20v-2.38c0-2.12 1-3.12 1-5.62 0-2.72-1.5-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z' }],
    ['path', { d: 'M16 17h4' }],
    ['path', { d: 'M4 13h4' }],
  ],
  moon: [['path', { d: 'M12 3.9a5.4 5.4 0 0 0 8.1 8.1 8.1 8.1 0 1 1-8.1-8.1Z' }]],
  sun: [
    ['circle', { cx: '12', cy: '12', r: '4' }],
    ['path', { d: 'M12 2.8v1.6M12 19.6v1.6M2.8 12h1.6M19.6 12h1.6M5.5 5.5l1.1 1.1M17.4 17.4l1.1 1.1M5.5 18.5l1.1-1.1M17.4 6.6l1.1-1.1' }],
  ],
  hourglass: [['path', { d: 'M5 3h14M5 21h14M7 3v4l10 10v4M17 3v4L7 17v4M9 6h6M9 19h6' }]],
  plus: [
    ['path', { d: 'M12 5v14' }],
    ['path', { d: 'M5 12h14' }],
  ],
  more: [
    ['circle', { cx: '5', cy: '12', r: '1' }],
    ['circle', { cx: '12', cy: '12', r: '1' }],
    ['circle', { cx: '19', cy: '12', r: '1' }],
  ],
  undo: [['path', { d: 'M9 13.5 4 8.5l5-5M4 8.5h9.5a6 6 0 0 1 0 12H11' }]],
  'undo-all': [['path', { d: 'M7 13.5 2 8.5l5-5M12.5 13.5l-5-5 5-5M7.5 8.5H15a6 6 0 0 1 0 12h-2.5' }]],
  reset: [['path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5' }]],
  save: [
    ['path', { d: 'M6 4h9.6L20 8.4V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z' }],
    ['path', { d: 'M8 4v4.6h6.6V4M7.4 20v-6.6h9.2V20' }],
  ],
  'expand-all': [['path', { d: 'm7 15 5 5 5-5M7 9l5-5 5 5' }]],
  'collapse-all': [['path', { d: 'm7 20 5-5 5 5M7 4l5 5 5-5' }]],
  'arrow-up': [['path', { d: 'm5 12 7-7 7 7M12 19V5' }]],
  /** 外链：在新窗口打开 */
  external: [['path', { d: 'M14 4h6v6M20 4l-8.5 8.5M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4' }]],
  'arrow-down': [['path', { d: 'M12 5v14M19 12l-7 7-7-7' }]],
  replace: [
    ['path', { d: 'M14 4a2 2 0 0 1 2-2M16 10a2 2 0 0 1-2-2M20 2a2 2 0 0 1 2 2M22 8a2 2 0 0 1-2 2' }],
    ['path', { d: 'm3 7 3 3 3-3M6 10V5a3 3 0 0 1 3-3h1' }],
    ['rect', { x: '2', y: '14', width: '8', height: '8', rx: '2' }],
  ],
  'replace-all': [
    ['path', { d: 'M14 14a2 2 0 0 1 2-2M14 4a2 2 0 0 1 2-2M16 10a2 2 0 0 1-2-2M16 22a2 2 0 0 1-2-2M20 12a2 2 0 0 1 2 2M20 2a2 2 0 0 1 2 2M22 20a2 2 0 0 1-2 2M22 8a2 2 0 0 1-2 2' }],
    ['path', { d: 'm3 7 3 3 3-3M6 10V5a3 3 0 0 1 3-3h1' }],
    ['rect', { x: '2', y: '14', width: '8', height: '8', rx: '2' }],
  ],
  'case-sensitive': [
    ['path', { d: 'm3 15 4-8 4 8M4 13h6M21 9v6' }],
    ['circle', { cx: '18', cy: '12', r: '3' }],
  ],
  'whole-word': [
    ['circle', { cx: '7', cy: '12', r: '3' }],
    ['circle', { cx: '17', cy: '12', r: '3' }],
    ['path', { d: 'M10 9v6M14 7v8M22 17v1c0 .5-.5 1-1 1H3c-.5 0-1-.5-1-1v-1' }],
  ],
  regex: [
    ['path', { d: 'M17 3v10M12.67 5.5l8.66 5M12.67 10.5l8.66-5' }],
    ['path', { d: 'M9 17a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2v-2z' }],
  ],
  'chevron-left': [['path', { d: 'm15 18-6-6 6-6' }]],
  'chevron-right': [['path', { d: 'm9 18 6-6-6-6' }]],
  'radio-on': [
    ['circle', { cx: '12', cy: '12', r: '7' }],
    ['circle', { cx: '12', cy: '12', r: '3', fill: 'currentColor' }],
  ],
  'radio-off': [
    ['circle', { cx: '12', cy: '12', r: '7' }],
  ],
  warning: [
    ['path', { d: 'M10.3 4.2 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z' }],
    ['path', { d: 'M12 9.5v4' }],
    ['path', { d: 'M12 17h.01' }],
  ],
  help: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'M9.6 9.3a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.1-2.5 3.6' }],
    ['path', { d: 'M12 16.8h.01' }],
  ],
  // An available update: a solid up arrow with a straight stem, so it does not read as an alert mark.
  update: [
    ['path', { d: 'M12 3.5 18.5 10.5H13.9V19a1 1 0 0 1-1 1h-1.8a1 1 0 0 1-1-1V10.5H5.5Z', fill: 'currentColor', 'stroke-width': '1.2' }],
  ],
  menu: [['path', { d: 'M4 6.5h16M4 12h13M4 17.5h8' }]],
  sidebar: [
    ['rect', { x: '3.5', y: '4.5', width: '17', height: '15', rx: '2.5' }],
    ['path', { d: 'M9.5 4.5v15' }],
  ],
  calendar: [
    ['rect', { x: '3.5', y: '5', width: '17', height: '15.5', rx: '2.5' }],
    ['path', { d: 'M8 3v4' }],
    ['path', { d: 'M16 3v4' }],
    ['path', { d: 'M3.5 10h17' }],
  ],
};

const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** One of SHAPES as markup, with `more` drawn over it. */
const shape = (name, more = '') => icon(SHAPES[name].map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('') + more);
/** The pet pages' icons as markup. What the settings window draws too is its SHAPES drawing. */
export const ICONS = {
  chat: shape('message'),
  moon: shape('moon'),
  sun: shape('sun'),
  play: shape('play'),
  pause: shape('pause'),
  settings: shape('settings'),
  power: shape('power'),
  mic: shape('mic'),
  // the same microphone struck through
  micOff: shape('mic', '<path d="M4 4l16 16"/>'),
  sound: icon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  soundOff: icon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  // a frame open at its top right corner, a smaller corner inside it and an arrow out to the open corner: the size on screen
  resize: icon('<path d="M11 3.5H5.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V13"/><path d="M13.5 15H9v-4.5"/><path d="M20.5 3.5 10 14M15 3.5h5.5V9"/>'),
  // a circle half filled: the transparency slider
  fade: icon('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="currentColor"/>'),
  // a screen with a pointer on it: computer use, and struck through while it is off
  computer: icon('<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/><path d="m10 7.5 1.6 5.2 1.1-2 2.1-1.1z"/>'),
  computerOff: icon('<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/><path d="m10 7.5 1.6 5.2 1.1-2 2.1-1.1z"/><path d="M4 3l16 16"/>'),
  // a T-shirt: the dressing page
  shirt: shape('shirt'),
  eye: shape('eye'),
  // the chat page: the typing box's button that carries the draft there, and the mark on what was sent from it
  expand: icon('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>'),
  // an arrow up: the typing box's send button, drawn on a round button
  send: icon('<path d="M12 18.5v-13M6.5 11 12 5.5l5.5 5.5"/>'),
  // a page that opens in the browser
  external: shape('external'),
  upload: shape('upload'),
  // Steam's crank in a ring, in the lines of these icons: what comes from the Workshop
  steam: icon('<circle cx="12" cy="12" r="8.5"/><circle cx="14.7" cy="9.7" r="2.6"/><path d="m12.6 11.6-3.4 3.2M4 13.3l5 2.2"/><circle cx="9" cy="15.3" r="1.1" fill="currentColor"/>'),
  // three stacked layers: the list of Worlds
  boxes: shape('boxes'),
  // a pointer over a dashed window: clicks pass through to what lies below
  through: icon('<path d="m4 4 5.2 13 1.9-5.4 5.4-1.9z"/><path d="M14 14h6.5v6.5H14z" stroke-dasharray="2 2.2"/>'),
  eyeOff: shape('eye-off'),
  // how much the pet walks on its own, as a gauge: low, middle, high
  roam_off: icon('<path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16 7 13.2"/><circle cx="12" cy="16" r="1.2" fill="currentColor"/>'),
  roam_calm: icon('<path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16V10"/><circle cx="12" cy="16" r="1.2" fill="currentColor"/>'),
  roam_free: icon('<path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16l5-2.8"/><circle cx="12" cy="16" r="1.2" fill="currentColor"/><path d="M19.5 6.5l1.5-1.5M21 10h1.5"/>'),
  // the personas the introduction offers (pet.css gives each its move when picked): a magnifier, a goblet, a hammer,
  // a heart, a snowflake, the whale with its spout
  persona_coo: icon('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'),
  persona_grail: icon('<path d="M6.5 4h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 13v6M8 20h8"/>'),
  persona_forge: icon('<path d="M12.5 5.5l3-3 5 5-3 3z"/><path d="M14 9l-9.5 9.5"/>'),
  persona_heart: icon('<path d="M12 19.5s-7-4.3-7-9.6a3.9 3.9 0 0 1 7-2.4 3.9 3.9 0 0 1 7 2.4c0 5.3-7 9.6-7 9.6z"/>'),
  persona_winter: icon('<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5L12 6l2.5-1.5M9.5 19.5L12 18l2.5 1.5"/>'),
  persona_whale: icon('<path d="M3 13c0-3 2.6-5 6.5-5 3.3 0 5.4 1.6 7 3.3.8.8 1.6 1.2 2.5 1.2"/><path d="M3 13c0 3.1 3 5 7.5 5 4.4 0 7.5-2.2 8.5-5.5"/><path d="M19 12.5c.2-1.8 1-3.2 2.5-4-1.6-.2-2.8.3-3.6 1.4-.4-1.4-1.4-2.2-3-2.4"/><path class="spout" d="M8 5.5V3.5M6.3 4.3 8 5.5l1.7-1.2"/><circle cx="7" cy="12" r=".6" fill="currentColor"/>'),
  // activity above the pet; separate parts let each small icon move in its own way
  status_think: icon('<circle cx="4" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="20" cy="12" r="1.5"/>'),
  status_read: icon('<path d="M6 3h9l4 4v14H6zM14 3v5h5"/><path class="scan" d="M9 11h7"/>'),
  status_browse: icon('<path d="M3 19V5h7l2 3h9v11"/><path class="flap" d="M3 19 5 10h17l-3 9z"/>'),
  status_search: icon('<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>'),
  status_write: icon('<path d="m5 15 11-11 4 4L9 19l-5 1zM13 7l4 4M5 15l4 4"/>'),
  status_delete: icon('<path d="m6 8 1 13h10l1-13M10 11v6M14 11v6"/><path class="lid" d="M4 6h16M9 6V3h6v3"/>'),
  status_save: icon('<path d="M4 15v6h16v-6"/><path class="arrow" d="M12 3v12m-4-4 4 4 4-4"/>'),
  status_look: icon('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle class="pupil" cx="12" cy="12" r="2.5"/>'),
  status_click: icon('<path d="m5 3 3 17 4-6 7-2z"/><path class="ripple" d="M3 7H1M8 2V1M2 2l1 1"/>'),
  status_scroll: icon('<rect x="5" y="2" width="14" height="20" rx="7"/><path class="wheel" d="M12 6v5m-2-3 2-2 2 2"/>'),
  status_type: icon('<path d="M3 20h18"/><g class="keycap"><rect x="5" y="4" width="14" height="12" rx="3"/><path d="M9 8h6m-3 0v5"/></g>'),
  status_wait: shape('hourglass'),
  status_alarm: icon('<circle cx="12" cy="13" r="7"/><path d="M12 9v4l3 2M3 5l3-3M18 2l3 3M7 20l-2 2M17 20l2 2"/>'),
  status_work: shape('settings'),
  pencil: shape('pencil'),
  /** A five-pointed star: save the look worn as a new one. */
  addLook: icon('<path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z"/>'),
  /** A floppy disk: save the changes to the look picked. */
  saveLook: shape('save'),
  undo: shape('undo'),
  redo: icon('<path d="m15 13.5 5-5-5-5"/><path d="M20 8.5h-9.5a6 6 0 0 0 0 12H13"/>'),
  // two arrows crossing over
  shuffle: icon('<path d="M3 7h2.6c1.3 0 2.5.6 3.2 1.7l4.4 6.6c.7 1.1 1.9 1.7 3.2 1.7H20.5M3 17h2.6c1.3 0 2.5-.6 3.2-1.7l.5-.8M12.7 9.5l.5-.8c.7-1.1 1.9-1.7 3.2-1.7h4.1"/><path d="m17.8 4.2 2.8 2.8-2.8 2.8M17.8 14.2l2.8 2.8-2.8 2.8"/>'),
  close: shape('close'),
  // a part left empty
  nothing: icon('<circle cx="12" cy="12" r="8.5"/><path d="m6 18 12-12"/>'),
  back: shape('chevron-left'),
  forward: shape('chevron-right'),
  check: shape('check'),
  info: shape('info'),
  trash: shape('trash'),
};
