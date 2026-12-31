'use strict';

// =====================================================================
// 定数（Android版 MemsProtocol.kt / MemsCommand.kt / BleEcuDataSource.kt と同じ値）
// =====================================================================

// ATOM Lite ファームの Nordic UART Service
const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_TX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // スマホ → ECU
const NUS_RX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // ECU → スマホ（通知）

const CMD = {
  INIT_A: 0xCA, INIT_B: 0x75, HEARTBEAT: 0xF4, ID_REQUEST: 0xD0,
  REQ_80: 0x80, REQ_7D: 0x7D, CLEAR_FAULTS: 0xCC,
  // ラボ版: 学習値の全初期化（MEMSFCRの Reset ECU と同じ）、ステップモーター位置の読み取り（librosco）
  RESET_ADAPTIVES: 0xFA, IAC_POSITION: 0xFB,
  // ラボ版: 点火時期の補正を1段動かす（返事は「動かした後の値」1バイト）
  IGN_UP: 0x93, IGN_DOWN: 0x94,
};
const FRAME80_SIZE = 28;
const FRAME7D_SIZE = 32;
// v0.9.2: ECUの返事は先頭バイト(=フレーム全体のバイト数)の長さどおりに読む。許す範囲（Android版 MemsProtocol.kt と同じ）
const MIN_FRAME_80 = 14;
const MIN_FRAME_7D = 2;
const MAX_FRAME_SIZE = 64;
// 0x7Dに答えないECUは、一度も取れないまま連続でこの回数失敗したら諦めて0x80だけで続ける
const GIVE_UP_7D_AFTER = 2;
// Android版 build.gradle.kts の versionName と同じ。接続画面の一番下に出す
const APP_VERSION = '0.9.5-lab';
// ラボ版: 0xFB（ステップモーター位置）をこの回数に1回読む。答えないECUは3回続けて失敗したらその接続中は読まない
const IAC_FB_EVERY = 20;
const GIVE_UP_IAC_FB_AFTER = 3;
// 12-10: 0xFBの定期読み取りは止める（Android版ラボと同じ）。カイさんのMEMS1.3では0xFBを送ると
// IAC(0x80の18番目)がその場の値で固まり、ギアを入れた時に開かずアイドルが下がった。
const READ_IAC_FB = false;
const ECHO_TIMEOUT_MS = 1500;
const FRAME_TIMEOUT_MS = 3000;
const GATT_CONNECT_TIMEOUT_MS = 8000;
const CONNECT_ATTEMPTS = 3;
const CONNECT_RETRY_DELAY_MS = 1000;
// セル中にATOM LiteのACC電源が落ちて切れる → 最長60秒、1.5秒おきにつなぎ直す
const AUTO_RECONNECT_WINDOW_MS = 60000;
const AUTO_RECONNECT_INTERVAL_MS = 1500;
// 切断がこの時間続いたら、画面つけっぱなしを解除する（この後、iPhone本体の自動ロックの時間で消える。Android版と同じ）
const NO_SIGNAL_SCREEN_OFF_MS = 10000;
const POLL_FAILS_BEFORE_RECONNECT = 3;
// 0x7D（ラムダ・燃料トリム等）は2回に1回だけ取り、メーターに使う0x80の更新を速くする
// （iPhone実車で両方毎回だと毎秒2.3回だった）
const FRAME7D_EVERY = 2;
const TEMP_OFFSET_C = 55;
// 短期燃料トリムの基準値（MEMSFCRの rosco.go と同じ。実車でもオープンループ中は100ちょうど）
const STFT_CENTER = 100;
const FUEL_TRIM_CENTER = 128;
// グラフ（GaugeViewModel.MAX_HISTORY_SIZE と同じ）
const MAX_HISTORY_SIZE = 150;
// ログ（DataLogger.kt / GaugeViewModel.kt と同じ）
// 先頭11列はMEMSGaugeと同じ並び、それ以降はAndroid版 DataLogger.kt と同じ追加列
const LOG_HEADER = '#time,engineSpeed,waterTemp,intakeAirTemp,throttleVoltage,'
  + 'manifoldPressure,idleBypassPos,mainVoltage,idleswitch,closedloop,lambdaVoltage_mV,'
  + 'ambientTemp,fuelTemp,throttleAngle,airFuelRatio,parkNeutralSwitch,'
  + 'coolantTempSensorFault,intakeAirTempSensorFault,fuelPumpCircuitFault,throttlePotCircuitFault,'
  + 'idleSpeedDeviation,idleError,idleBasePos,ignitionAdvance,coilTime,'
  + 'lambdaFrequency,lambdaDutyCycle,lambdaStatus,longTermFuelTrim,shortTermFuelTrim,'
  + 'purgeDutyCycle,dtc2,dtc3,dtc4,idleHot,idleSpeedOffset,dtc0,dtc1,'
  // ラボ版の追加列（Android版ラボと同じ名前）
  + 'crankshaftPos,ignitionAdvanceOffset,gpsSpeed,stepperLimit,iacPositionFb,gearSignal,gpsLat,gpsLon';
const MAX_LOG_FILES = 50;
const LOG_AUTO_STOP_AFTER_MS = 30000;
const LOG_FLUSH_INTERVAL_MS = 3000;
// 夜間モード（NightModeManager.kt と同じ時間帯）
const NIGHT_START_HOUR = 18;
const NIGHT_END_HOUR = 6;

// =====================================================================
// 文言（Android版 values/strings.xml と values-en/strings.xml と同じ。
// iPhone版だけにある文言は同じ調子で追加）。既定は日本語（LocaleManager.kt と同じ）
// =====================================================================

const I18N = {
  ja: {
    appTitle: 'ローバーミニ MEMS診断（ラボ版）',
    langToggle: 'EN',
    lead: 'Bluetoothアダプター（ATOM Lite）経由で、ローバーミニのエンジンのコンピューター（ECU）のデータを表示します。',
    connectBt: 'Bluetoothで接続',
    chooseOther: '別のアダプターを選ぶ',
    reconnect: 'もう一度つなぐ',
    startDemo: 'デモモードで開始',
    openLogs: '保存したログを見る',
    aboutTitle: 'このアプリについて',
    aboutVideos: '使い方動画（YouTube）',
    aboutSupport: '開発を応援する（Ko-fi）',
    contactButton: 'つながらない時の連絡',
    contactNote: 'フォームが開き、接続の記録が入ります。入っていない時は貼り付けてください（コピー済み）。',
    version: 'バージョン {0}（ベータ）',
    demoNote: 'デモモード: 実車やケーブルが無くても、サンプルデータでアプリの画面をお試しいただけます。',
    noBluetooth: 'このブラウザはBluetoothに対応していません。iPhoneでは「Bluefy」、AndroidではChromeで開いてください。デモモードと保存したログはこのままお試しいただけます。',
    connectFailed: '接続に失敗しました。配線・電源・ECUの状態を確認してもう一度お試しください。',
    connectionLost: '接続が切れました。キーがONになっているか確認して、もう一度つないでください。',
    btError: 'Bluetoothのエラー: {0}',
    modeSimple: 'シンプル',
    modeDetail: '詳細',
    modeCharts: 'グラフ',
    modeAnalog: 'アナログ',
    modeDigital: 'デジタル',
    logList: 'ログ一覧',
    clearFaults: 'エラークリア',
    clearOk: 'エラーコードをクリアしました',
    clearNg: 'クリアに失敗しました',
    recording: '記録中',
    posOk: '位置: 記録中',
    waiting: 'データ待機中…',
    disconnect: '切断',
    exitDemo: '終了',
    statusDisconnected: '未接続',
    statusConnecting: '接続中…',
    statusConnected: 'MEMS 接続済み{0}',
    idSuffix: '(ID: {0})',
    statusReconnecting: '再接続中…',
    statusDemo: 'デモモード',
    faultBannerNg: 'センサーエラー・詳細を確認',
    faultBannerOk: 'センサーエラーなし',
    faultSection: 'センサーエラー診断',
    faultError: 'エラーあり',
    faultNormal: '正常',
    enabled: '有効',
    disabled: '無効',
    chartsNotEnough: 'グラフに表示するデータがまだ足りません',
    selectGauge: '表示するメーターを選択',
    cancel: 'キャンセル',
    close: '閉じる',
    back: '戻る',
    refresh: '更新',
    share: '共有',
    delete: '削除',
    viewChart: 'グラフで見る',
    actuatorTitle: '部品テスト',
    actuatorDesc: '各部品・センサーを手動でテストできます。ONにすると正常ならリレーの動作音がします。',
    canTest: 'テスト可能',
    cannotTest: 'エンジン停止時のみ',
    runTest: 'テスト実行',
    actDone: '{0}: 実行しました',
    actFailed: '{0}: 実行に失敗しました',
    fanNote: '電動ファンはECU制御ではありません',
    logsTitle: '記録済みログ',
    logsNote: 'このiPhone（Bluefy）の中に保存されたログです。最大50件まで、古い順に自動で削除されます。',
    logsEmpty: 'まだログがありません',
    recordingTag: '記録中',
    deleteConfirm: '{0} を削除しますか？',
    loading: '読み込み中…',
    noChartData: 'グラフに表示できるデータがありません',
    diagTitle: '診断用の記録',
    diagRaw: '送受信を全部記録する',
    copyLog: '記録をコピー',
    clearLog: '記録を消す',
    copied: 'コピーしました',
    selected: '選択しました（コピーしてください）',
    testPage: '接続テスト用ページ',
    rate: '更新: 毎秒 {0} 回',
    style: 'スタイル',
    styleFace: '文字盤',
    faceCream: 'クリーム',
    faceBlack: 'ブラック',
    styleNeedle: 'タコメーターの針',
    needleSmooth: 'なめらか',
    needleChrono: 'クロノメトリック',
    demoRev: '空ぶかし(デモ)',
    // ラボ版: デジタル画面(HUD)・ログ解析（Android版ラボ strings.xml と同じ文言）
    hudFaultMulti: 'センサーエラー{0}件',
    hudNoErrors: 'センサーエラーなし',
    hudGpsOff: '位置情報の許可なし',
    hudGpsSearching: 'GPS受信待ち',
    gpsHelpTitle: '車速が出ません',
    gpsHelpDenied: 'このページで位置情報が許可されていません。iPhoneの「設定」→「プライバシーとセキュリティ」→「位置情報サービス」→「Bluefy」を「このアプリの使用中」にしてください。もうなっている時は、このページを読み込み直してつなぎ直し、確認が出たら「許可」を押してください。',
    gpsHelpWaiting: '位置情報が届いていません。屋根のある駐車場やトンネルでは届かないことがあり、届けば自動で車速が出ます。外でも出ない時は、Bluefyを終了して開き直し、つなぐ前に出る位置情報の確認で「許可」を押してください。',
    gpsRetry: 'もう一度試す',
    gpsClose: '閉じる',
    hudWater: '水温',
    speedometer: 'スピードメーター',
    analyze: '解析する', analyzeBack: '← ログ一覧に戻る',
    analyzeTooBig: 'ログが長すぎてそのまま渡せません。開いた解析ページの「CSVログを読み込む」から、このログを選んでください。',
    analyzeNoSupport: 'このブラウザではログを圧縮して渡せません。開いた解析ページの「CSVログを読み込む」から、このログを選んでください。',
  },
  en: {
    appTitle: 'Rover Mini MEMS Diagnostics (Lab)',
    langToggle: 'JA',
    lead: 'Shows data from the engine computer (ECU) of a Rover Mini through the Bluetooth adapter (ATOM Lite).',
    connectBt: 'Connect via Bluetooth',
    chooseOther: 'Choose another adapter',
    reconnect: 'Reconnect',
    startDemo: 'Start Demo Mode',
    openLogs: 'View Saved Logs',
    aboutTitle: 'About This App',
    aboutVideos: 'How-to Videos (YouTube)',
    aboutSupport: 'Support Development (Ko-fi)',
    contactButton: 'Contact Us About Connection Problems',
    contactNote: 'Opens a form with the connection record filled in. If it is empty, just paste (already copied).',
    version: 'Version {0} (beta)',
    demoNote: 'Demo Mode: Try the app\'s screens with sample data, even without a real car or cable.',
    noBluetooth: 'This browser doesn\'t support Bluetooth. On iPhone, open this page in "Bluefy"; on Android, use Chrome. Demo Mode and saved logs still work here.',
    connectFailed: 'Connection failed. Please check the wiring, power, and ECU, then try again.',
    connectionLost: 'Connection lost. Check that the ignition key is ON, then connect again.',
    btError: 'Bluetooth error: {0}',
    modeSimple: 'Simple',
    modeDetail: 'Detailed',
    modeCharts: 'Charts',
    modeAnalog: 'Analog',
    modeDigital: 'Digital',
    logList: 'Log List',
    clearFaults: 'Clear Errors',
    clearOk: 'Fault codes cleared',
    clearNg: 'Clear failed',
    recording: 'Recording',
    posOk: 'Position: recording',
    waiting: 'Waiting for data…',
    disconnect: 'Disconnect',
    exitDemo: 'Exit',
    statusDisconnected: 'Disconnected',
    statusConnecting: 'Connecting…',
    statusConnected: 'MEMS Connected{0}',
    idSuffix: ' (ID: {0})',
    statusReconnecting: 'Reconnecting…',
    statusDemo: 'Demo Mode',
    faultBannerNg: 'Sensor error - see Detailed',
    faultBannerOk: 'No sensor errors',
    faultSection: 'Sensor Error Diagnostics',
    faultError: 'Error',
    faultNormal: 'Normal',
    enabled: 'Enabled',
    disabled: 'Disabled',
    chartsNotEnough: 'Not enough data yet to show a chart',
    selectGauge: 'Select gauge to display',
    cancel: 'Cancel',
    close: 'Close',
    back: 'Back',
    refresh: 'Refresh',
    share: 'Share',
    delete: 'Delete',
    viewChart: 'View Chart',
    actuatorTitle: 'Component Test',
    actuatorDesc: 'Manually test individual components and sensors. Turning one ON should click the relay if it\'s working.',
    canTest: 'Tests available',
    cannotTest: 'Engine must be stopped',
    runTest: 'Run Test',
    actDone: '{0}: Done',
    actFailed: '{0}: Failed',
    fanNote: 'Electric fans aren\'t controlled by the ECU',
    logsTitle: 'Saved Logs',
    logsNote: 'Logs saved inside Bluefy on this iPhone. Up to 50 are kept; the oldest are deleted automatically.',
    logsEmpty: 'No logs yet',
    recordingTag: 'Recording',
    deleteConfirm: 'Delete {0}?',
    loading: 'Loading…',
    noChartData: 'No data available to chart',
    diagTitle: 'Diagnostic log',
    diagRaw: 'Record every byte sent and received',
    copyLog: 'Copy log',
    clearLog: 'Clear log',
    copied: 'Copied',
    selected: 'Selected (please copy it)',
    testPage: 'Connection test page',
    rate: 'Updates: {0} per second',
    style: 'Style',
    styleFace: 'Dial',
    faceCream: 'Cream',
    faceBlack: 'Black',
    styleNeedle: 'Tachometer needle',
    needleSmooth: 'Smooth',
    needleChrono: 'Chronometric',
    demoRev: 'Rev (demo)',
    hudFaultMulti: '{0} sensor errors',
    hudNoErrors: 'No sensor errors',
    hudGpsOff: 'GPS permission off',
    hudGpsSearching: 'GPS searching',
    gpsHelpTitle: 'No speed reading',
    gpsHelpDenied: 'Location is not allowed for this page. In iPhone Settings, open Privacy & Security > Location Services > Bluefy and choose "While Using the App". If it is already set, reload this page, reconnect, and tap "Allow" when asked.',
    gpsHelpWaiting: 'No location received yet. It may not work in covered parking or tunnels; speed appears automatically once location is received. If it fails outdoors, close and reopen Bluefy, then tap "Allow" on the location prompt before connecting.',
    gpsRetry: 'Try again',
    gpsClose: 'Close',
    hudWater: 'WATER',
    speedometer: 'Speedometer',
    analyze: 'Analyze', analyzeBack: '← Back to logs',
    analyzeTooBig: 'This log is too long to pass directly. Please pick it with "Load a CSV log" on the analysis page.',
    analyzeNoSupport: 'This browser cannot compress the log to pass it. Please pick it with "Load a CSV log" on the analysis page.',
  },
};
let lang = store('lang') === 'en' ? 'en' : 'ja';
function t(key, ...args) {
  let s = I18N[lang][key] ?? I18N.ja[key] ?? key;
  args.forEach((a, i) => { s = s.replace(`{${i}}`, a); });
  return s;
}
// { ja, en } の組から今の言語のほうを取る
function tx(pair) { return pair[lang] ?? pair.ja; }

// =====================================================================
// 表示項目（文言は Android版 strings.xml / values-en と同じ）
// =====================================================================

const METRICS = {
  rpm: {
    label: { ja: 'RPM', en: 'RPM' }, fmt: (d) => `${d.rpm}`,
    desc: { ja: 'エンジンの回転数(1分間あたりの回転数)です。', en: 'Engine speed, in revolutions per minute.' },
    range: { ja: '目安: アイドリング中は750〜1000rpm程度', en: 'Typical: around 750-1000 rpm at idle' },
  },
  map: {
    label: { ja: 'MAP(kPa)', en: 'MAP(kPa)' }, fmt: (d) => `${d.map}`,
    desc: {
      ja: '吸気マニホールド内の圧力です。数値が低いほど負圧(スロットルが閉じている)、大気圧(約100kPa)に近いほどアクセル全開に近い状態です。',
      en: 'Pressure inside the intake manifold. Lower means more vacuum (throttle closed); closer to atmospheric (about 100kPa) means closer to wide-open throttle.',
    },
    range: { ja: '目安: アイドリング中は25〜45kPa、全開付近で90kPa以上', en: 'Typical: 25-45kPa at idle, 90kPa+ near wide-open throttle' },
  },
  tps: {
    label: { ja: 'TPS(V)', en: 'TPS(V)' }, fmt: (d) => d.tpsV.toFixed(2),
    desc: { ja: 'スロットルポジションセンサー(アクセル開度)の電圧です。', en: 'Throttle position sensor voltage (accelerator opening).' },
    range: { ja: '目安: アクセルを離した状態で0.3〜0.7V、全開でおよそ4.0V以上', en: 'Typical: 0.3-0.7V with foot off the pedal, about 4.0V+ at wide open' },
  },
  coolant: {
    label: { ja: '水温(C)', en: 'Coolant(C)' }, fmt: (d) => `${d.coolant}`,
    desc: { ja: 'エンジン冷却水の温度です。', en: 'Engine coolant temperature.' },
    range: {
      ja: '目安: 暖機完了後は80〜105°C。それを大きく超える場合はオーバーヒートの兆候です。',
      en: 'Typical: 80-105°C once warmed up. Well above that is a sign of overheating.',
    },
  },
  intake: {
    label: { ja: '吸気温(C)', en: 'Intake(C)' }, fmt: (d) => `${d.intake}`,
    desc: {
      ja: 'エンジンに吸い込む空気の温度です。外気温+エンジン熱の影響を受けます。',
      en: 'Temperature of the air drawn into the engine. Affected by outside air temperature plus engine heat.',
    },
    range: { ja: '目安: 外気温〜外気温+30°C程度', en: 'Typical: roughly outside air temp up to outside air temp + 30°C' },
  },
  battery: {
    label: { ja: 'Bat(V)', en: 'Bat(V)' }, fmt: (d) => d.battery.toFixed(2),
    desc: {
      ja: 'バッテリー電圧です。エンジン停止中と始動中で目安が変わります。',
      en: 'Battery voltage. The typical range differs between engine off and running.',
    },
    range: {
      ja: '目安: エンジン停止中12.0〜12.8V、始動中(充電中)13.5〜14.8V',
      en: 'Typical: 12.0-12.8V engine off, 13.5-14.8V running (charging)',
    },
  },
  ignition: {
    label: { ja: '点火進角', en: 'Ign. Advance' }, fmt: (d) => d.ignition.toFixed(1),
    desc: {
      ja: '点火タイミング(上死点より何度手前で点火するか)です。回転数や負荷で変動します。',
      en: 'Ignition timing (how many degrees before top dead center it fires). Varies with rpm and load.',
    },
    range: { ja: '目安: アイドリング中は5〜15°程度', en: 'Typical: roughly 5-15° at idle' },
  },
  lambda: {
    label: { ja: 'Lambda(mV)', en: 'Lambda(mV)' }, fmt: (d) => (d.lambdaMv == null ? '--' : `${d.lambdaMv}`),
    desc: {
      ja: 'O2(酸素)センサーの電圧です。クローズドループ制御中は0〜1000mVの間で細かく上下に振れるのが正常です。',
      en: 'O2 (oxygen) sensor voltage. Fine, continuous swings between 0-1000mV are normal while in closed-loop control.',
    },
    range: { ja: '目安: 平均でおよそ450mV付近を振れながら変動', en: 'Typical: swinging around an average of roughly 450mV' },
  },
  fuelTrim: {
    label: { ja: '燃料トリム(%)', en: 'Fuel Trim(%)' }, fmt: (d) => (d.ltft == null ? '--' : signed(d.ltft)),
    desc: {
      ja: 'ECUが基本の燃料噴射量をどれだけ補正しているかです。0%が「補正なし」の基準値で、プラスは燃料を足している(薄い)、マイナスは燃料を減らしている(濃い)方向です。',
      en: 'How much the ECU is correcting the base fuel injection amount. 0% is the "no correction" baseline — positive means adding fuel (lean), negative means removing fuel (rich).',
    },
    range: {
      ja: '目安: ±10%以内。±25%を超える場合は燃料系統やO2センサーの点検をおすすめします。',
      en: 'Typical: within ±10%. Above ±25% suggests checking the fuel system or O2 sensor.',
    },
  },
};

// アナログメーター。目盛りの補正値は Android版 GaugeScreen.kt の実測値と同じ。
// キーは METRICS と共通（選択画面の名前は METRICS の label を使う）
const DIALS = {
  rpm: {
    min: 0, max: 8000, value: (d) => d.rpm, text: (d) => `${d.rpm} rpm`,
    scale: [[0, -0.0367], [1000, 0.1000], [2000, 0.2408], [3000, 0.3692], [4000, 0.5008],
      [5000, 0.6336], [6000, 0.7649], [7000, 0.8940], [8000, 1.0325]],
    box: { top: 0.629, h: 0.076, w: 0.29 },
  },
  coolant: {
    min: 40, max: 120, value: (d) => d.coolant, text: (d) => `${d.coolant} °C`,
    scale: [[40, 0], [120, 1]],
    box: { top: 0.648, h: 0.095, w: 0.27 },
  },
  battery: {
    min: 8, max: 16, value: (d) => d.battery, text: (d) => `${d.battery.toFixed(1)} V`,
    scale: [[8, 0.0478], [10, 0.2637], [11, 0.3700], [11.5, 0.4341], [12, 0.4998], [12.5, 0.5606],
      [13, 0.6275], [13.5, 0.6890], [14, 0.7538], [14.5, 0.8136], [15, 0.8735], [16, 0.9605]],
    box: { top: 0.629, h: 0.076, w: 0.21 },
  },
  map: {
    min: 0, max: 100, value: (d) => d.map, text: (d) => `${d.map} kPa`,
    scale: [[0, -0.0031], [40, 0.3829], [50, 0.4978], [60, 0.6146], [70, 0.7285],
      [80, 0.8503], [90, 0.9633], [100, 1.0680]],
    box: { top: 0.629, h: 0.076, w: 0.21 },
  },
  // ラボ版: スピードメーター。ECUは車速を持たないので、実車はスマホのGPS、デモはデモの車速
  // （Android版ラボ AnalogGaugeGrid の speedSpec と同じ目盛り・窓・針の長さ）
  speed: {
    label: { ja: 'スピードメーター', en: 'Speedometer' },
    min: 0, max: 200, value: (d) => currentSpeed() ?? 0,
    text: (d) => { const v = currentSpeed(); return v == null ? '-- km/h' : `${Math.round(v)} km/h`; },
    scale: [[0, -0.07292], [200, 0.96875]], // 等間隔: 20km/hごとに25度、110km/hが真上
    // 画像の窓より大きい黒い窓を上から重ねて、文字をタコメーター以上の大きさにする（11-21）
    box: { top: 0.735, h: 0.095, w: 0.36, cover: true },
    // 目盛りを外側へ広げた文字盤(12-25)に合わせて針を伸ばす
    needleScale: 1.08,
  },
};
// ラボ版のスマホの初期配置は 左=スピードメーター、右=タコメーター（Android版ラボ phone_lab2 と同じ）
const DIAL_ORDER = ['speed', 'rpm', 'coolant', 'battery', 'map'];
// 文字盤の画像。ブラックは同じ名前に _black を付けたもの（Android版 skinnedFaceRes と同じ）
function faceSrc(key) { return `img/${key}${faceSkin === 'black' ? '_black' : ''}.webp?v=20261228`; }
function needleSrc() { return faceSkin === 'black' ? 'img/needle_black.webp' : 'img/needle.webp'; }
const DIAL_START_DEG = 150;
const DIAL_SWEEP_DEG = 240;
const SWIPE_THRESHOLD_PX = 56;

// 詳細画面の「？」で出す短い説明（Android版 strings.xml の help_*）
const HELP = {
  rpm: { ja: 'エンジンの1分間あたりの回転数です。アイドリング中はECUが一定の回転を保つように調整しています。', en: 'Engine revolutions per minute. At idle the ECU keeps it steady.' },
  coolant: { ja: '冷却水の温度です。ECUは冷えている間は燃料を多めにするなど、この値をもとに調整します。', en: 'Coolant temperature. The ECU uses it to decide things like adding extra fuel while cold.' },
  intake: { ja: 'エンジンが吸い込む空気の温度です。外気温にエンジンルームの熱が少し乗った値で、水温とは別のセンサーです。', en: 'Temperature of the air going into the engine: outside air plus a little engine-bay heat. A separate sensor from coolant.' },
  map: { ja: '吸気管の中の圧力です。アイドル中は低め、アクセルを踏むと上がります。この車のECUはこの値で燃料の量を決めるので、アイドル中にいつもより高いと空気漏れのサインです。', en: 'Pressure inside the intake manifold. Low at idle, higher as you press the throttle. This ECU calculates fuel from it, so a higher-than-usual idle reading suggests an air leak.' },
  throttleV: { ja: 'スロットルがどれくらい開いているかを伝えるセンサーの電圧です。踏み込むほど上がります。', en: 'Voltage from the sensor that reports how far the throttle is open. It rises as you press the pedal.' },
  throttleAngle: { ja: 'スロットル電圧を角度に直した値です。中身はスロットル電圧と同じセンサーです。', en: 'Throttle voltage converted to an angle. Same sensor as throttle voltage.' },
  idleDev: { ja: 'アイドル中の回転の細かいブレ(目標からのズレ)です。大きく動き続ける時は、点火・燃料・IACの反応の遅れなどが考えられます。', en: 'Small wobble of idle speed around its target. If it keeps moving a lot, think ignition, fuelling or a slow idle valve.' },
  lambda: { ja: '排気の酸素から、混合気が濃いか薄いかを伝えるO2センサーの電圧です。正常なら0〜1000mVくらいを何度も行き来します。張り付いて動かない時はセンサーか配線を疑います。', en: 'O2 sensor voltage, telling the ECU if the mixture is rich or lean. When healthy it swings between about 0 and 1000 mV. If it sticks at one value, suspect the sensor or its wiring.' },
  iac: { ja: 'アイドル回転を保つために空気の通り道を開け閉めする小さなモーターの位置です。数字が大きいほど開き気味です。', en: 'Position of the small motor that opens an air bypass to hold idle speed. Higher means more open.' },
  battery: { ja: 'エンジンがかかっている間は発電機が充電します。走行中も12V前後のまま上がらない時は、発電かアースの不良が考えられます。', en: 'With the engine running, the alternator charges the battery. If it stays near 12 V while running, suspect charging or a bad earth.' },
  lambdaStatus: { ja: 'ECUがO2センサーを「使える状態(有効)」と見ているかどうかです。', en: 'Whether the ECU treats the O2 sensor as usable (enabled).' },
  closedLoop: { ja: 'O2センサーを見ながら燃料をリアルタイムに微調整している状態です。暖まる前などは、決まった値で燃料を出す状態(オープンループ)になります。', en: 'The ECU is fine-tuning fuel in real time from the O2 sensor. Before warm-up it uses fixed values instead (open loop).' },
  idleBase: { ja: 'IACポジションの基準になる位置です。冷えている時は高め、暖まると低めになります。', en: 'Reference position for the IAC. Higher when cold, lower when warm.' },
  idleError: { ja: 'ECUのデータの20番目の値です。資料でも意味がはっきりせず、参考値です。', en: 'Byte 20 of the ECU data. Its meaning is not settled in the documentation; reference only.' },
  ignition: { ja: 'ピストンが一番上に来る少し手前で火花を飛ばす、その「手前の角度」です。回転数や負荷で変わります。', en: 'How many degrees before the piston reaches the top the spark fires. It changes with RPM and load.' },
  trimLong: { ja: 'ECUが燃料の基本量に足し引きしている量の、落ち着いた平均です。+は足している、-は減らしている。ずっと0付近なら調子が良い証拠です。', en: 'The settled average of how much fuel the ECU adds (+) or removes (-). Staying near 0 means things are well matched.' },
  trimShort: { ja: '燃料の足し引きの、今この瞬間の素早い調整量です。+は足している、-は減らしています。', en: 'The fast, moment-to-moment fuel correction. + adds fuel, - removes it.' },
  canister: { ja: 'キャニスターにたまった燃料の蒸気を吸気側へ戻すバルブの開き具合です。資料では「使われない」とされますが、実車では0〜80で動いていました。参考値です。', en: 'How far open the valve is that returns fuel vapour from the canister to the intake. Documented as unused, but it moved 0-80 on a real car. Reference only.' },
  idleSwitch: { ja: 'アクセルペダルに付いているスイッチです。ECUはこのスイッチで、アクセルが戻っている(アイドル)かを判断します。アクセルを踏むとON、足を離すとOFFになります(ECUが送ってくる値をそのまま表示しています)。', en: 'The switch on the accelerator pedal. The ECU uses it to know when the throttle is closed (idle). ON when you press the pedal, OFF when your foot is off (shown exactly as the ECU sends it).' },
  gearSignal: { ja: 'AT車で、ギアを入れるとONになる信号です(実車の2速で確認)。ONになると、ECUはアイドリングが下がらないよう空気を足します。MT車ではエアコンの信号の可能性があります。', en: 'On automatics, turns ON when a gear is selected (checked in 2nd on a real car). When it is ON, the ECU adds air so the idle does not drop. On manual cars it may be the A/C signal instead.' },
  parkNeutral: { ja: 'AT車で、シフトがPかNに入っているかを表すスイッチです(MemsFCRによる)。実車では走行中もONのままのことがあり、意味は確認中です。', en: 'On automatics, whether the shifter is in P or N (per MemsFCR). On a real car it sometimes stayed ON while driving, so this is still being checked.' },
  coil: { ja: '点火コイルに電気をためた時間です。長すぎる時は、コイルや配線の不具合のサインのことがあります。', en: 'How long the ignition coil was charged. Too long can point to a coil or wiring problem.' },
  faults: { ja: 'ECUが自分で「このセンサー・回路がおかしい」と見つけた時に赤くなります。センサーやコネクター、配線を確認してください。', en: 'Turns red when the ECU itself detects a problem with that sensor or circuit. Check the sensor, connector and wiring.' },
};

const FAULTS = [
  { key: 'coolant', icon: '🌡️', lamp: { ja: '水温', en: 'Coolant' }, label: { ja: '水温センサーエラー', en: 'Coolant Sensor Error' } },
  { key: 'intake', icon: '💨', lamp: { ja: '吸気', en: 'Intake' }, label: { ja: '吸気温度センサーエラー', en: 'Intake Temp Sensor Error' } },
  { key: 'fuelPump', icon: '⛽', lamp: { ja: '燃料', en: 'Fuel' }, label: { ja: '燃料ポンプ回路エラー', en: 'Fuel Pump Circuit Error' } },
  { key: 'throttle', icon: '⚡', lamp: { ja: 'スロットル', en: 'Throttle' }, label: { ja: 'スロットルポット回路エラー', en: 'Throttle Pot Circuit Error' } },
];

// 接続中のグラフ（GaugeScreen.kt の ChartsView と同じ7項目）
const LIVE_CHARTS = [
  { label: { ja: '回転数(rpm)', en: 'Engine Speed (rpm)' }, value: (d) => d.rpm },
  { label: { ja: '水温(°C)', en: 'Coolant (°C)' }, value: (d) => d.coolant },
  { label: { ja: '吸気温度(°C)', en: 'Intake Temp (°C)' }, value: (d) => d.intake },
  { label: { ja: 'MAP(kPa)', en: 'MAP (kPa)' }, value: (d) => d.map },
  { label: { ja: 'バッテリー電圧(V)', en: 'Battery Voltage (V)' }, value: (d) => d.battery },
  { label: { ja: '点火進角(°)', en: 'Ignition Advance (°)' }, value: (d) => d.ignition },
  { label: { ja: 'ラムダ電圧(mV)', en: 'Lambda Voltage (mV)' }, value: (d) => d.lambdaMv },
];
// 保存したログのグラフ（LogChartScreen.kt / LogFileParser.kt と同じ列）
const LOG_COLUMNS = [
  ['engineSpeed', { ja: '回転数(rpm)', en: 'Engine Speed (rpm)' }],
  ['waterTemp', { ja: '水温(°C)', en: 'Coolant (°C)' }],
  ['intakeAirTemp', { ja: '吸気温度(°C)', en: 'Intake Temp (°C)' }],
  ['throttleVoltage', { ja: 'スロットル電圧(V)', en: 'Throttle Voltage (V)' }],
  ['manifoldPressure', { ja: 'MAP(kPa)', en: 'MAP (kPa)' }],
  ['idleBypassPos', { ja: 'IACポジション', en: 'IAC Position' }],
  ['mainVoltage', { ja: 'バッテリー電圧(V)', en: 'Battery Voltage (V)' }],
  ['lambdaVoltage_mV', { ja: 'ラムダ電圧(mV)', en: 'Lambda Voltage (mV)' }],
  ['throttleAngle', { ja: 'スロットル開度(°)', en: 'Throttle Angle (°)' }],
  ['ignitionAdvance', { ja: '点火進角(°)', en: 'Ignition Advance (°)' }],
  ['coilTime', { ja: 'コイル時間(ms)', en: 'Coil Time (ms)' }],
  ['longTermFuelTrim', { ja: '燃料トリム(長期)', en: 'Fuel Trim (Long)' }],
  ['shortTermFuelTrim', { ja: '燃料トリム(短期)', en: 'Fuel Trim (Short)' }],
  ['idleSpeedDeviation', { ja: 'アイドル回転偏差', en: 'Idle Speed Deviation' }],
  ['idleError', { ja: 'アイドルエラー', en: 'Idle Error' }],
  ['idleBasePos', { ja: 'アイドルベース位置', en: 'Idle Base Position' }],
];

// 部品テスト（Android版 ActuatorControls.kt / MemsCommand.kt と同じ）。
// MEMSFCRにある「Temperature Gauge」はコマンド値が未確認のため入れない
const ACTUATORS = [
  { label: { ja: '燃料ポンプ', en: 'Fuel Pump' }, on: 0x11, off: 0x01 },
  { label: { ja: 'マニホールドヒーター', en: 'Manifold Heater' }, on: 0x12, off: 0x02 },
  { label: { ja: 'エアコン', en: 'A/C' }, on: 0x13, off: 0x03 },
  { label: { ja: 'パージバルブ', en: 'Purge Valve' }, on: 0x18, off: 0x08 },
  { label: { ja: 'ラムダヒーター', en: 'Lambda Heater' }, on: 0x19, off: 0x09 },
  // このミニはファンを水温スイッチで直接動かす配線で、ECUからは動かない（実車確認済み）
  { label: { ja: 'ファン1', en: 'Fan 1' }, on: 0x1D, off: 0x0D, unsupported: true },
  { label: { ja: 'ファン2', en: 'Fan 2' }, on: 0x1E, off: 0x0E, unsupported: true },
  { label: { ja: 'インジェクター', en: 'Injector' }, on: 0xF7 },
  { label: { ja: 'イグニッションコイル', en: 'Ignition Coil' }, on: 0xF8 },
];

// =====================================================================
// 小物
// =====================================================================

function $(id) { return document.getElementById(id); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n, w = 2) => String(n).padStart(w, '0');
function signed(n) { return (n > 0 ? '+' : '') + n; }
function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}
function store(key, value) {
  try {
    // ラボ版は公開版と同じドメインなので、設定が混ざらないよう名前の頭に lab. を付ける
    if (value === undefined) return localStorage.getItem('lab.' + key);
    localStorage.setItem('lab.' + key, value);
  } catch (e) { /* 保存できない環境でも動くようにする */ }
  return null;
}
function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

// ---------- 診断用の記録（中身は開発者向けなので日本語のまま） ----------
const t0 = performance.now();
const logLines = [];
let rawLogging = false;
// 「つながらない時の連絡」でフォームに入れる分。GPSなど接続以外の記録は入れない
const contactLines = [];
function log(msg, forContact = true) {
  const line = `${((performance.now() - t0) / 1000).toFixed(3).padStart(8, ' ')}  ${msg}`;
  logLines.push(line);
  if (forContact) {
    contactLines.push(line.trim());
    if (contactLines.length > 300) contactLines.shift();
  }
  if (logLines.length > 3000) logLines.splice(0, 1000);
  const el = $('log');
  if ($('diag').open) {
    el.textContent += line + '\n';
    if (el.textContent.length > 80000) el.textContent = logLines.slice(-500).join('\n') + '\n';
    el.scrollTop = el.scrollHeight;
  }
}

// ---------- つながらない時の連絡（Android版 ContactForm.kt と同じ） ----------
// フォームを開いて接続の記録を最初から入れておく。ここからは送信しない（利用者が見て送信する）。
// 質問の番号（entry.…）はフォームの質問を消して作り直すと変わるので、その時はここも直す
const CONTACT_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSe1ySVCckyfkSu2iNedxQOzoo6MeHNciLIBuoLQF-nmCm5rCQ/viewform';
const CONTACT_MAX_URL = 7000; // 7,500字までは確認済み、約8,800字でエラー（2026-12-28）
function contactHead() {
  return `RoverMEMS iPhone ${APP_VERSION} / ${new Date().toLocaleString('ja-JP')}\n${navigator.userAgent}`;
}
function contactUrl() {
  // iPhoneの機種はここからは分からないので、フォームで本人に書いてもらう
  const url = `${CONTACT_FORM}?usp=pp_url&entry.1822028078=${encodeURIComponent(contactHead())}`;
  // 新しい行から順に、入るだけ入れる
  let room = CONTACT_MAX_URL - url.length;
  const kept = [];
  for (let i = contactLines.length - 1; i >= 0; i--) {
    const enc = encodeURIComponent(`\n${contactLines[i]}`);
    if (enc.length > room) break;
    room -= enc.length;
    kept.unshift(enc);
  }
  return url + kept.join('');
}
// リンクのまま開く（ボタンから開くとブラウザに止められることがあるため、押した時に行き先だけ入れる）
function openContactForm(e) {
  e.currentTarget.href = contactUrl();
  try {
    navigator.clipboard.writeText(`${contactHead()}\n${contactLines.join('\n')}`).catch(() => {});
  } catch (err) { /* コピーできなくてもフォームは開く */ }
}

// =====================================================================
// Bluetooth の送受信
// =====================================================================

let device = null;
let txChar = null;
let rxChar = null;
let rxBuf = [];
let waiter = null;

function onNotify(event) {
  const dv = event.target.value;
  const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
  for (const b of bytes) rxBuf.push(b);
  if (rawLogging) log(`← ${hex(bytes)}`);
  if (waiter && rxBuf.length >= waiter.n) {
    const w = waiter;
    waiter = null;
    clearTimeout(w.timer);
    w.resolve(rxBuf.splice(0, w.n));
  }
}
function readExactly(n, timeoutMs) {
  return new Promise((resolve) => {
    if (rxBuf.length >= n) { resolve(rxBuf.splice(0, n)); return; }
    const timer = setTimeout(() => { waiter = null; resolve(null); }, timeoutMs);
    waiter = { n, resolve, timer };
  });
}
function abortRead() {
  if (waiter) {
    const w = waiter;
    waiter = null;
    clearTimeout(w.timer);
    w.resolve(null);
  }
}
function flushStale() {
  if (rxBuf.length) {
    log(`（読み捨て: ${hex(rxBuf)}）`);
    rxBuf = [];
  }
}
async function write(bytes) {
  const data = new Uint8Array(bytes);
  if (rawLogging) log(`→ ${hex(data)}`);
  // ファームは応答なし書き込み(WRITE_NR)前提
  if (txChar.writeValueWithoutResponse) await txChar.writeValueWithoutResponse(data);
  else await txChar.writeValue(data);
}
async function sendCommand(cmd) {
  flushStale();
  try {
    await write([cmd]);
  } catch (e) {
    log(`✗ ${hex([cmd])} 送信失敗: ${e.message}`);
    return false;
  }
  const echo = await readExactly(1, ECHO_TIMEOUT_MS);
  if (!echo) { log(`✗ ${hex([cmd])} のエコーが返らない`); return false; }
  if (echo[0] !== cmd) { log(`✗ ${hex([cmd])} のエコーが違う: ${hex(echo)}`); return false; }
  return true;
}
// コマンドを送り、エコーの後ろの「先頭1バイト=フレーム全体のバイト数」に従って最後まで読む。
// 28/32に決め打ちすると、長さの違うECU（92年式で「データ待機中」のまま動かなかった報告、10-12）で
// 読み終わらない。期待より短ければ0で埋め、長ければ切り捨てて expectedSize にそろえる（MemsProtocol.readFrame と同じ）
async function requestFrame(cmd, expectedSize, minSize) {
  if (!(await sendCommand(cmd))) return null;
  const first = await readExactly(1, FRAME_TIMEOUT_MS);
  if (!first) { log(`✗ ${hex([cmd])} の長さバイトが届かない`); return null; }
  const size = first[0];
  if (size < minSize || size > MAX_FRAME_SIZE) { log(`✗ ${hex([cmd])} のフレーム長がおかしい: ${size}`); return null; }
  const rest = size > 1 ? await readExactly(size - 1, FRAME_TIMEOUT_MS) : [];
  if (!rest) { log(`✗ ${hex([cmd])} のデータが届かない（長さ ${size}）`); return null; }
  if (size !== expectedSize) log(`△ ${hex([cmd])} のフレーム長 ${size} は通常の ${expectedSize} と違う`);
  const frame = first.concat(rest);
  while (frame.length < expectedSize) frame.push(0);
  return frame.slice(0, expectedSize);
}

async function openGatt() {
  const tStart = performance.now();
  let server;
  try {
    server = await withTimeout(device.gatt.connect(), GATT_CONNECT_TIMEOUT_MS, 'Bluetooth接続がタイムアウト');
  } catch (e) {
    try { device.gatt.disconnect(); } catch (e2) { /* 無視 */ }
    throw e;
  }
  const service = await server.getPrimaryService(NUS_SERVICE);
  txChar = await service.getCharacteristic(NUS_TX);
  if (rxChar) rxChar.removeEventListener('characteristicvaluechanged', onNotify);
  rxChar = await service.getCharacteristic(NUS_RX);
  rxChar.addEventListener('characteristicvaluechanged', onNotify);
  await rxChar.startNotifications();
  rxBuf = [];
  log(`Bluetooth接続 ${Math.round(performance.now() - tStart)}ms`);
}

// MemsProtocol.initLink と同じ手順
async function initLink() {
  // つなぎ直した後は、前の接続の0x7Dの状態を引き継がない
  got7dEver = false;
  fail7d = 0;
  skip7d = false;
  lastIacFb = null;
  failIacFb = 0;
  skipIacFb = false;
  lastDtc0 = -1;
  lastDtc1 = -1;
  const prevRaw = rawLogging;
  rawLogging = true; // 初期化中は常に全部記録
  const tStart = performance.now();
  try {
    if (!(await sendCommand(CMD.INIT_A))) return null;
    if (!(await sendCommand(CMD.INIT_B))) return null;
    if (!(await sendCommand(CMD.HEARTBEAT))) return null;
    // F4 のエコーの後に1バイト来る（本来 00）。来なくても先へ進む
    if (!(await readExactly(1, 1000))) log('△ F4 の後の1バイトが来なかった（続行）');
    if (!(await sendCommand(CMD.ID_REQUEST))) return null;
    const id = await readExactly(4, FRAME_TIMEOUT_MS);
    if (!id) { log('✗ ECUの型番応答が来ない'); return null; }
    log(`✓ 初期化成功 ${Math.round(performance.now() - tStart)}ms　型番 ${hex(id)}`);
    return hex(id);
  } finally {
    rawLogging = prevRaw;
  }
}

// =====================================================================
// 受け取ったデータの変換（Android版 MemsData.fromFrames と同じ）
// =====================================================================

function parseFrames(f80, f7d) {
  const d = {
    rpm: (f80[1] << 8) | f80[2],
    coolant: f80[3] - TEMP_OFFSET_C,
    ambient: f80[4] - TEMP_OFFSET_C,
    intake: f80[5] - TEMP_OFFSET_C,
    fuelTemp: f80[6] - TEMP_OFFSET_C,
    map: f80[7],
    battery: f80[8] / 10,
    tpsV: f80[9] * 0.02,
    parkNeutral: f80[12] !== 0,
    // offset 11: AT車でギアを入れるとON（12-10実車・2速で確認。MEMSFCRの呼び名は「aircon」）
    gearSignal: f80[11] !== 0,
    // 0x80の故障バイトそのまま。画面に出しているのは下の4ビットだけ（残りは実車テストでどれが動くか確かめる用）
    dtc0: f80[13],
    dtc1: f80[14],
    faults: {
      coolant: (f80[13] & 0x01) !== 0,
      intake: (f80[13] & 0x02) !== 0,
      fuelPump: (f80[14] & 0x02) !== 0,
      throttle: (f80[14] & 0x80) !== 0,
    },
    // アイドルスイッチは offset 10（librosco・MEMSFCRと同じ）。12-10まではoffset 18のbit4を
    // 使っていたが、実車でIACの数字に合わせて変わるだけだと分かった（MemsData.kt のコメント参照）
    idleSwitch: f80[10] !== 0,
    iac: f80[18],
    // MEMSFCRの解析で使う生の値（ログ解析ツール用）
    idleHot: f80[16],
    idleDeviation: (f80[19] << 8) | f80[20],
    ignition: f80[22] * 0.5 - 24,
    coilMs: ((f80[23] << 8) | f80[24]) * 0.002,
    // 開発者モード・ログ用（Android版 MemsFrame80 の offset 21 / 25）
    advanceOffset: f80[21],
    crankshaftPos: f80[25],
    throttleAngle: null, afr: null, lambdaMv: null, lambdaFreq: null, lambdaDuty: null,
    lambdaStatus: null, closedLoop: null, ltft: null, stft: null, canister: null,
    idleBase: null, idleError: null, dtc2: null, dtc3: null, dtc4: null, idleSpeedOffset: null,
    stepperLimit: null, iacFb: null,
  };
  if (f7d) {
    Object.assign(d, {
      throttleAngle: f7d[2] * 0.6,
      afr: f7d[4] / 10,
      lambdaMv: f7d[6] * 5,
      lambdaFreq: f7d[7],
      lambdaDuty: f7d[8],
      lambdaStatus: f7d[9] !== 0,
      closedLoop: f7d[10] !== 0,
      ltft: f7d[11] - FUEL_TRIM_CENTER,
      stft: f7d[12] - STFT_CENTER,
      canister: f7d[13],
      idleBase: f7d[15],
      idleError: f7d[20],
      // 意味が公開されていない故障バイト。ログ解析ツールが0以外を知らせるため、そのまま記録する
      dtc2: f7d[5],
      dtc3: f7d[14],
      dtc4: f7d[17],
      idleSpeedOffset: f7d[19],
      // ラボ版: ステップモーター限界の目安（0x7D 0x1F。MEMSFCRの呼び名は jack count。何を数えているかは未確認）
      stepperLimit: f7d[31],
    });
  }
  return d;
}

// =====================================================================
// 接続の流れ（接続 → 初期化 → データ取得 → 切れたら自動つなぎ直し）
// =====================================================================

let session = 0; // 切断・デモ開始などで増やし、古いループを止める
let userStopped = true;
let ecuId = null;
let demoTimer = null;
// エラークリア・部品テストなど、データ取得の合間に送る1回きりのコマンド
const commandQueue = [];

async function establish(my, attempts) {
  for (let a = 1; a <= attempts; a++) {
    if (my !== session) return false;
    try {
      if (!device.gatt.connected) await openGatt();
    } catch (e) {
      log(`✗ Bluetooth接続失敗: ${e.message}`);
      if (a < attempts) await sleep(CONNECT_RETRY_DELAY_MS);
      continue;
    }
    if (my !== session) return false;
    const id = await initLink();
    if (id) { ecuId = id; return true; }
    if (a < attempts) await sleep(CONNECT_RETRY_DELAY_MS);
  }
  return false;
}

// 0x7Dに答えないECU用の状態（一度も取れないまま連続で失敗したら、その接続中は0x80だけで表示を続ける）
let got7dEver = false;
let fail7d = 0;
let skip7d = false;
// 故障バイトが変わった時だけ記録に残す（実車のセンサー外しテスト用）
let lastDtc0 = -1;
let lastDtc1 = -1;
// ラボ版: 0xFBの最後の答え（0x80のIACポジションと同じ物差しか比べる記録用）
let lastIacFb = null;
let failIacFb = 0;
let skipIacFb = false;

let lastRate = null;
async function pollLoop(my) {
  let fails = 0;
  let cycle = 0;
  let last7d = null;
  let rateCount = 0;
  let rateStart = performance.now();
  setState('connected');
  while (my === session) {
    while (commandQueue.length && my === session) {
      const { cmd, label, resolve, adjust, queuedAt } = commandQueue.shift();
      if (adjust) {
        // 点火時期の補正: 送る直前にもエンジン停止を確かめる。つなぎ直しで古くなった命令は送らない
        const safe = lastData && lastData.rpm === 0 && performance.now() - queuedAt < 3000;
        const r = safe && (await sendCommand(cmd)) ? await readExactly(1, ECHO_TIMEOUT_MS) : null;
        log(`${r ? '✓' : '✗'} ${label}（${hex([cmd])}）→ ${r ? r[0] : safe ? '返事なし' : '送らなかった'}`);
        resolve(r ? r[0] : null);
        continue;
      }
      // エラークリア・部品テストとも、エコーの後に1バイト返ってくる（MemsProtocol.kt と同じ）
      const ok = (await sendCommand(cmd)) && (await readExactly(1, ECHO_TIMEOUT_MS)) !== null;
      log(`${ok ? '✓' : '✗'} ${label}（${hex([cmd])}）`);
      resolve(ok);
    }
    if (!device.gatt.connected) return;
    const f80 = await requestFrame(CMD.REQ_80, FRAME80_SIZE, MIN_FRAME_80);
    const ok = f80 !== null;
    if (ok && !skip7d && (cycle % FRAME7D_EVERY === 0 || !last7d)) {
      const f7d = await requestFrame(CMD.REQ_7D, FRAME7D_SIZE, MIN_FRAME_7D);
      if (f7d) {
        last7d = f7d;
        got7dEver = true;
        fail7d = 0;
      } else {
        // 0x7Dが取れなくても0x80のデータは表示する（取れない項目は「--」）
        fail7d++;
        if (!got7dEver && fail7d >= GIVE_UP_7D_AFTER) {
          skip7d = true;
          log('△ ECUが0x7Dに答えないので、0x80だけで続けます');
        }
      }
    }
    if (my !== session) return;
    if (!ok) {
      fails++;
      if (fails >= POLL_FAILS_BEFORE_RECONNECT || !device.gatt.connected) return;
      continue;
    }
    fails = 0;
    cycle++;
    if (f80[13] !== lastDtc0 || f80[14] !== lastDtc1) {
      log(`fault bytes changed: dtc0=${hexByte(f80[13])} dtc1=${hexByte(f80[14])} (was ${lastDtc0 < 0 ? 'none' : `${hexByte(lastDtc0)}/${hexByte(lastDtc1)}`})`);
      lastDtc0 = f80[13];
      lastDtc1 = f80[14];
    }
    if (READ_IAC_FB && !skipIacFb && cycle % IAC_FB_EVERY === 1) {
      const r = (await sendCommand(CMD.IAC_POSITION)) ? await readExactly(1, ECHO_TIMEOUT_MS) : null;
      if (r) { lastIacFb = r[0]; failIacFb = 0; }
      else if (++failIacFb >= GIVE_UP_IAC_FB_AFTER) { skipIacFb = true; log('△ ECUが0xFBに答えないので、ステップ位置の読み取りをやめます'); }
      if (my !== session) return;
    }
    const parsed = parseFrames(f80, last7d);
    parsed.iacFb = lastIacFb;
    onData(parsed, true);
    rateCount++;
    if (rateCount === 20) {
      lastRate = (20000 / (performance.now() - rateStart)).toFixed(1);
      $('rateNote').textContent = t('rate', lastRate);
      log(`更新 毎秒 ${lastRate} 回`);
      rateCount = 0;
      rateStart = performance.now();
    }
  }
}

async function reconnectLoop(my) {
  const deadline = performance.now() + AUTO_RECONNECT_WINDOW_MS;
  while (performance.now() < deadline) {
    await sleep(AUTO_RECONNECT_INTERVAL_MS);
    if (my !== session) return false;
    log('つなぎ直し中…');
    if (await establish(my, 1)) {
      log('✓ つなぎ直し成功');
      return true;
    }
  }
  log('✗ 60秒たってもつながらないので諦めました');
  return false;
}

async function runBle() {
  const my = ++session;
  userStopped = false;
  if (state !== 'reconnecting') setState('connecting');
  acquireWakeLock();
  if (!(await establish(my, CONNECT_ATTEMPTS))) {
    if (my === session) failConnection(['connectFailed']);
    return;
  }
  while (my === session) {
    await pollLoop(my);
    if (my !== session) return;
    setState('reconnecting');
    const screenOffTimer = setTimeout(() => { if (my === session) releaseWakeLock(); }, NO_SIGNAL_SCREEN_OFF_MS);
    const reconnected = await reconnectLoop(my);
    clearTimeout(screenOffTimer);
    if (!reconnected) {
      if (my === session) failConnection(['connectionLost']);
      return;
    }
    acquireWakeLock();
  }
}

// message は [文言キー, 差し込む値...]（言語を切り替えた時に訳し直せるように）
function failConnection(message) {
  session++;
  failQueuedCommands();
  releaseWakeLock();
  try { if (device && device.gatt.connected) device.gatt.disconnect(); } catch (e) { /* 無視 */ }
  setState('error', message);
}

function onGattDisconnected() {
  log('Bluetoothが切断されました');
  if (!userStopped) abortRead(); // 待っている読み込みをすぐ終わらせて、つなぎ直しへ
}

async function chooseDeviceAndConnect() {
  let picked;
  try {
    picked = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'RoverMEMS' }],
      optionalServices: [NUS_SERVICE],
    });
  } catch (e) {
    if (e.name !== 'NotFoundError') {
      log(`エラー: ${e.name} ${e.message}`);
      setState('error', ['btError', e.message]);
    }
    return;
  }
  if (device && device !== picked) device.removeEventListener('gattserverdisconnected', onGattDisconnected);
  if (device !== picked) picked.addEventListener('gattserverdisconnected', onGattDisconnected);
  device = picked;
  log(`機器: ${device.name}`);
  runBle();
}

// アナログ画面の再接続ボタン: 自動つなぎ直しの待ち時間を待たずに、すぐつなぎ直す
function reconnectNow() {
  if (!device || state === 'demo') return;
  log('手動でつなぎ直し');
  try { if (device.gatt.connected) device.gatt.disconnect(); } catch (e) { /* 無視 */ }
  setState('reconnecting');
  runBle();
}

function stopAll() {
  userStopped = true;
  session++;
  abortRead();
  failQueuedCommands();
  if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
  try { if (device && device.gatt.connected) device.gatt.disconnect(); } catch (e) { /* 無視 */ }
  releaseWakeLock();
  stopLogging();
  setState('idle');
}

function failQueuedCommands() {
  while (commandQueue.length) commandQueue.shift().resolve(false);
}
function queueCommand(cmd, label) {
  if (state === 'demo') { log(`（デモ）${label}`); return Promise.resolve(true); }
  if (state !== 'connected') return Promise.resolve(false);
  return new Promise((resolve) => { commandQueue.push({ cmd, label, resolve }); });
}

// 点火時期の補正を1段動かし、ECUが返した「動かした後の値」を返す（返事が無ければ null）
let demoIgnOffset = 128;
async function queueAdjust(cmd, label) {
  if (state === 'demo') { await sleep(300); log(`（デモ）${label}`); demoIgnOffset += cmd === CMD.IGN_UP ? 1 : -1; return demoIgnOffset; }
  if (state !== 'connected') return null;
  const r = await new Promise((resolve) => { commandQueue.push({ cmd, label, resolve, adjust: true, queuedAt: performance.now() }); });
  return typeof r === 'number' ? r : null;
}

// ---------- 画面を消さない（運転中に見るため） ----------
let wakeLock = null;
async function acquireWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { /* 対応していないブラウザでは何もしない */ }
}
function releaseWakeLock() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

// =====================================================================
// デモモード（Android版 MockEcuDataSource と同じく、実車なしで画面を試す）
// =====================================================================

// イグニッションON → 5秒後にセル(0.8秒) → エンジン始動（Android版 MockEcuDataSource と同じ流れ）
const DEMO_ENGINE_START_S = 5;
const DEMO_CRANK_S = 0.8;
// 空ぶかし: 上げ0.45秒 → 5000rpmで0.2秒 → 下げ2.8秒（実物の動画に合わせた Android版の値）
const REV_PEAK_RPM = 5000;
const REV_UP_S = 0.45;
const REV_HOLD_S = 0.2;
const REV_DOWN_S = 2.8;
let demoRevAt = null;
function revProfile(t, idle) {
  if (t < REV_UP_S) return [0.9, idle + (t / REV_UP_S) * (REV_PEAK_RPM - idle)];
  if (t < REV_UP_S + REV_HOLD_S) return [0.9, REV_PEAK_RPM];
  return [0.05, REV_PEAK_RPM - ((t - REV_UP_S - REV_HOLD_S) / REV_DOWN_S) * (REV_PEAK_RPM - idle)];
}

// ---------- ラボ版: 模擬のサーキット走行（Android版 CircuitDrive.kt と同じ考え方・同じ数値） ----------
// 直線(全開)→減速(アクセルOFF)→コーナー→立ち上がりを繰り返し、区間の長さはその都度ランダム。
// 数値は資料の値ではなく、動きが自然に見えるための仮の値。全開で6400rpmを超えたら1段上げ、
// 減速で4000rpmを切ったら1段下げる（回転数はギア比の割合だけ跳ぶ）。
const CIRCUIT_SEGS = [
  { throttle: 1.0, minS: 3.0, maxS: 5.0 },   // 直線
  { throttle: 0.0, minS: 1.0, maxS: 1.5, brake: true }, // 減速
  { throttle: 0.45, minS: 2.0, maxS: 3.0 },  // コーナー
  { throttle: 0.9, minS: 1.5, maxS: 2.5 },   // 立ち上がり
];
const GEAR_RATIO = [3.5, 2.1, 1.5, 1.15, 0.95]; // 大きいほど低いギア
const GEAR_ACC = [1500, 1050, 760, 560, 420];  // 全開時の上昇(rpm/秒)
class CircuitDrive {
  constructor() { Object.assign(this, { rpm: 900, throttle: 0, gear: 0, segIdx: 0, segLeft: 0, sinceShift: 1, seg: CIRCUIT_SEGS[0] }); }
  step(dt) {
    if (this.segLeft <= 0) {
      this.seg = CIRCUIT_SEGS[this.segIdx % CIRCUIT_SEGS.length];
      this.segIdx++;
      this.segLeft = this.seg.minS + Math.random() * (this.seg.maxS - this.seg.minS);
    }
    this.segLeft -= dt;
    this.sinceShift += dt;
    this.throttle = this.seg.throttle;
    this.rpm += this.throttle > 0
      ? (this.throttle * GEAR_ACC[this.gear] * (1 - this.rpm / 9000) - 160) * dt
      : -(160 + 700 * (this.rpm / 7000)) * dt; // エンジンブレーキ
    if (this.sinceShift > 0.4) {
      if (this.throttle >= 0.5 && this.rpm > 6400 && this.gear < GEAR_RATIO.length - 1) this.shift(this.gear + 1);
      else if (this.seg.brake && this.rpm < 4000 && this.gear > 0) this.shift(this.gear - 1);
    }
    this.rpm = Math.min(6800, Math.max(850, this.rpm));
  }
  shift(to) {
    this.rpm = Math.min(6800, Math.max(850, this.rpm * GEAR_RATIO[to] / GEAR_RATIO[this.gear]));
    this.gear = to;
    this.sinceShift = 0;
  }
}
// 模擬データの走り方（ラボ版の設定）。normal=今までの模擬 / circuit=サーキット走行
let driveProfile = store('drive') === 'circuit' ? 'circuit' : 'normal';
// iPhone版のデモは暖機の場面がないので、始動して少しアイドルしてから走り出す
const CIRCUIT_AFTER_S = 8;
// Android版はデモの1コマ(0.2秒)ごとに0.05秒ずつ進める（実時間の1/4の速さ）ので、見た目の速さを合わせる
const CIRCUIT_TIME_SCALE = 0.25;
const DEMO_IDLE_RPM = 850;
// デモの車速(km/h)。回転数に合わせたおおまかな値（Android版と同じ仮の式）
let demoSpeedKmh = null;

function startDemo() {
  stopAll();
  const my = ++session;
  demoRevAt = null;
  demoSpeedKmh = 0;
  const circuit = new CircuitDrive();
  let lastTick = performance.now();
  setState('demo');
  acquireWakeLock();
  const start = performance.now();
  demoTimer = setInterval(() => {
    if (my !== session) return;
    const now = performance.now();
    const sinceOn = (now - start) / 1000;
    const sec = sinceOn - DEMO_ENGINE_START_S - DEMO_CRANK_S; // エンジンがかかってからの秒数
    // 20秒周期: 0〜8秒アイドル → 8〜14秒で空ぶかし → 14〜20秒で戻る
    const phase = ((sec % 20) + 20) % 20;
    let rev = 0;
    if (phase >= 8 && phase < 11) rev = (phase - 8) / 3;
    else if (phase >= 11 && phase < 14) rev = 1;
    else if (phase >= 14 && phase < 17) rev = 1 - (phase - 14) / 3;
    const wobble = Math.sin(sec * 2.3) * 25;
    const d = {
      rpm: Math.round(860 + wobble + rev * 2400),
      coolant: Math.round(Math.min(88, 62 + Math.max(0, sec) * 0.6)),
      intake: 34 + (Math.round(sec * 0.05) % 3),
      map: Math.round(34 + rev * 30 + Math.sin(sec) * 1.5),
      battery: 14.1 + Math.sin(sec * 0.7) * 0.08,
      tpsV: 0.56 + rev * 1.4,
      parkNeutral: false,
      faults: { coolant: false, intake: false, fuelPump: false, throttle: false },
      idleSwitch: rev > 0, iac: 45, idleDeviation: Math.round(wobble), ignition: 12 + rev * 18,
      coilMs: 3.2, throttleAngle: rev * 40, afr: 14.7, lambdaMv: Math.round(450 + Math.sin(sec * 5) * 380),
      lambdaFreq: 12, lambdaDuty: 50, lambdaStatus: true, closedLoop: rev === 0, ltft: 2, stft: 0,
      canister: 0, idleBase: 30, idleError: 0, ambient: 200, fuelTemp: 200, dtc0: 0, dtc1: 0, dtc2: 0, dtc3: 0, dtc4: 0, idleHot: 30, idleSpeedOffset: 0,
      stepperLimit: 0, iacFb: null,
    };
    const tickDt = (now - lastTick) / 1000;
    lastTick = now;
    if (driveProfile === 'circuit' && sec >= CIRCUIT_AFTER_S) {
      circuit.step(Math.min(0.0625, tickDt * CIRCUIT_TIME_SCALE));
      const load = circuit.throttle;
      const rpm = Math.max(0, Math.round(circuit.rpm + 25 * Math.sin(sec * 2) + Math.random() * 20 - 10));
      Object.assign(d, {
        rpm, map: Math.round(35 + load * 60), tpsV: Math.min(4.5, 0.35 + load * 3.9), throttleAngle: load * 78,
        idleSwitch: load >= 0.1, closedLoop: load < 0.5, ignition: 8 + 14 * (1 - load),
      });
    }
    let revving = false;
    if (sec < 0) {
      // キーON（エンジン停止）とセルを回している間
      const cranking = sinceOn >= DEMO_ENGINE_START_S;
      Object.assign(d, {
        rpm: cranking ? 220 + Math.round(Math.random() * 30 - 15) : 0,
        battery: cranking ? 10.8 : 12.4, map: 98, tpsV: 0.56, coolant: 62, ignition: 0,
        idleSwitch: false, closedLoop: false, lambdaMv: 450, throttleAngle: 0,
      });
    } else {
      const revT = demoRevAt == null ? null : (now - demoRevAt) / 1000;
      if (revT != null && revT <= REV_UP_S + REV_HOLD_S + REV_DOWN_S) {
        revving = true;
        const [load, rpm] = revProfile(revT, 860);
        Object.assign(d, {
          rpm: Math.round(rpm), map: Math.round(30 + load * 60), tpsV: 0.56 + load * 3.4,
          throttleAngle: load * 80, idleSwitch: load >= 0.1, closedLoop: false,
        });
      }
    }
    // 止まったままの空ぶかし・始動前は0km/h
    demoSpeedKmh = sec < 0 || revving ? 0 : Math.min(120, Math.max(0, (d.rpm - DEMO_IDLE_RPM) / 40));
    onData(d, false);
  }, 250);
}

// =====================================================================
// ラボ版: スマホのGPSで車速を取る（Android版ラボ GpsSpeed.kt と同じ考え方）
//  - 実車につないでいる間はどの画面でもGPSを使う（デモ中は使わない）。位置情報の確認が走り出す前に出るよう、
//    ログ記録の開始を待たず、機器を選んでつなぎ始めた時から使う（12-24: 28分間一度も届かなかったため）
//  - 届かない時は自動でやり直し、一度も届かなければ理由をポップアップで出す
//  - アプリが裏に回っている間は止める。6秒更新が無ければ速度を消す（古い値を出し続けない）
// =====================================================================
const GPS_STALE_MS = 6000;
let gpsWatch = null;
let gpsSpeedKmh = null;
let gpsLastFixAt = 0;
let gpsDenied = false;
let gpsPos = null; // 今の位置 { lat, lon }
// 走った位置をログに残すか。自宅の場所も残るので初期値はオフ（Android版ラボと同じ）
let recordPosition = store('recordPosition') === '1';
function currentSpeed() { return state === 'demo' ? demoSpeedKmh : gpsSpeedKmh; }
function gpsWanted() {
  if (screen === 'speed') return document.visibilityState === 'visible'; // 車速だけ見る画面（接続なし）
  // 車速は位置の記録のオン/オフに関係なく取る
  return (!!logger.cur || (state !== 'demo' && isLive())) && document.visibilityState === 'visible';
}
const GPS_RETRY_MS = [10000, 20000, 30000, 60000]; // 届かない時にやり直すまでの時間（だんだん延ばす）
const GPS_HELP_MS = 25000; // つないでから一度も届かない時に知らせるまでの時間
let gpsStartedAt = 0; // 今の受け取りを始めた時刻
let gpsRetries = 0;
let gpsTrip = null; // 今回の接続 { startedAt, gotFix, helped }
// GPSの様子は、ページを閉じても後から原因を調べられるよう端末内にも残す（場所は書かない）
let gpsNotes = (store('gpsNotes') || '').split('\n').filter(Boolean);
if (gpsNotes.length) logLines.push('--- 前回までのGPSの様子 ---', ...gpsNotes, '---');
function gpsLog(msg) {
  log(msg, false);
  gpsNotes.push(`${new Date().toLocaleString('ja-JP')} ${msg}`);
  gpsNotes = gpsNotes.slice(-60);
  store('gpsNotes', gpsNotes.join('\n'));
}
function startGpsWatch() {
  let first = true;
  gpsStartedAt = Date.now();
  const id = navigator.geolocation.watchPosition((pos) => {
    const v = pos.coords.speed;
    gpsSpeedKmh = v == null || Number.isNaN(v) || v < 0 ? null : v * 3.6;
    gpsPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    gpsLastFixAt = Date.now();
    gpsDenied = false;
    gpsRetries = 0;
    if (gpsTrip) gpsTrip.gotFix = true;
    if ($('gpsDialog').open) $('gpsDialog').close();
    if (screen === 'speed') logSpeedOnly(pos.coords);
    if (first) { first = false; gpsLog(`GPS受信 誤差${Math.round(pos.coords.accuracy)}m 速度${v == null ? 'なし' : 'あり'}`); }
    render();
  }, (err) => {
    gpsLog(`GPSエラー: ${err.message} (code ${err.code})`);
    if (err.code === 1) {
      gpsDenied = true; // 許可されなかった。後で許可された時にやり直せるよう、いったん手放す
      if (gpsWatch != null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
      showGpsHelp();
    }
    render();
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  gpsWatch = id;
}
function updateGps() {
  const want = gpsWanted() && !!navigator.geolocation;
  if (want && gpsWatch == null) {
    if (gpsDenied) return; // 断られた後は、つなぎ直すか「もう一度試す」を押すまで聞き直さない
    if (!gpsTrip) gpsTrip = { startedAt: Date.now(), gotFix: false, helped: false };
    gpsLog('GPS開始');
    gpsRetries = 0;
    startGpsWatch();
  } else if (!want) {
    if (gpsWatch != null) {
      navigator.geolocation.clearWatch(gpsWatch);
      gpsWatch = null;
      gpsSpeedKmh = null;
      gpsPos = null;
      gpsLog('GPS停止');
    }
    if (!isLive() || state === 'demo') { // 切断した。次の接続では最初からやり直す
      gpsTrip = null;
      gpsDenied = false;
      if ($('gpsDialog').open) $('gpsDialog').close();
    }
  }
}
function retryGps(reason) {
  gpsLog(reason);
  gpsDenied = false;
  if (gpsWatch != null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
  if (gpsWanted() && navigator.geolocation) startGpsWatch();
}
// 車速が出ない理由を知らせる（1回の接続につき1回だけ。一度でも届いた後は出さない）
function showGpsHelp() {
  if (!gpsTrip || gpsTrip.helped || gpsTrip.gotFix || document.querySelector('dialog[open]')) return;
  gpsTrip.helped = true;
  $('gpsHelpTitle').textContent = t('gpsHelpTitle');
  $('gpsHelpText').textContent = t(gpsDenied ? 'gpsHelpDenied' : 'gpsHelpWaiting');
  $('gpsRetry').textContent = t('gpsRetry');
  $('gpsClose').textContent = t('gpsClose');
  $('gpsDialog').showModal();
}
function checkGps() {
  if (!gpsTrip || !gpsWanted()) return;
  const now = Date.now();
  if (gpsWatch != null && now - Math.max(gpsStartedAt, gpsLastFixAt) > GPS_RETRY_MS[Math.min(gpsRetries, GPS_RETRY_MS.length - 1)]) {
    gpsRetries++;
    retryGps(`GPSが届かないのでやり直し(${gpsRetries}回目)`);
  }
  if (gpsDenied || now - gpsTrip.startedAt > GPS_HELP_MS) showGpsHelp();
}
setInterval(checkGps, 1000);
setInterval(() => {
  if ((gpsSpeedKmh != null || gpsPos) && Date.now() - gpsLastFixAt > GPS_STALE_MS) { gpsSpeedKmh = null; gpsPos = null; render(); }
}, 1000);
document.addEventListener('visibilitychange', () => updateGps());
// 設定のチェック。オンにした時に位置情報の許可を求め、断られたらオフに戻す
function setRecordPosition(on) {
  recordPosition = on;
  store('recordPosition', on ? '1' : '0');
  $('optRecordPos').checked = on;
  updateGps();
}
function onRecordPositionChange(on) {
  setRecordPosition(on);
  if (on) askLocationPermission();
}
// 車速にも位置の記録にも使う許可。断られたら位置の記録はオフに戻す
function askLocationPermission() {
  if (!navigator.geolocation) { setRecordPosition(false); return; }
  navigator.geolocation.getCurrentPosition(() => {}, (err) => {
    if (err.code !== 1) return; // 電波が無いだけならオンのまま
    setRecordPosition(false);
    alert('位置情報の許可が必要です');
  }, { enableHighAccuracy: true, timeout: 20000 });
}

// 開いた時、Bluetoothにつなぐ前に位置情報の許可を取っておく。Bluefyでは、つなぐ操作の後だと確認が画面に出ず、
// 許可待ちのまま止まる（12-25 カイさんのiPhoneで確認）。断られた時は、つないだ後のポップアップで知らせる
function askLocationOnOpen() {
  if (!navigator.geolocation || isLive()) return;
  gpsLog('開いた時の位置情報の確認');
  navigator.geolocation.getCurrentPosition(() => gpsLog('位置情報: 許可あり'),
    (err) => gpsLog(`位置情報: ${err.message} (code ${err.code})`), { enableHighAccuracy: true, timeout: 20000 });
}

// =====================================================================
// ログ記録（DataLogger.kt と同じCSV。iPhoneでは端末内のIndexedDBに保存）
// =====================================================================

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('rovermems-lab', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('logs', { keyPath: 'id' });
        db.createObjectStore('chunks', { autoIncrement: true }).createIndex('logId', 'logId');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    // 容量が足りなくなっても勝手に消されないようにお願いする（対応ブラウザのみ）
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* 無視 */ }
  }
  return dbPromise;
}
function txDone(tr) {
  return new Promise((resolve, reject) => {
    tr.oncomplete = () => resolve();
    tr.onerror = () => reject(tr.error);
    tr.onabort = () => reject(tr.error);
  });
}
function reqResult(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function listLogs() {
  const db = await openDb();
  const all = await reqResult(db.transaction('logs').objectStore('logs').getAll());
  return all.sort((a, b) => b.created - a.created);
}
async function readLogText(id) {
  const db = await openDb();
  const tr = db.transaction('chunks');
  const chunks = await reqResult(tr.objectStore('chunks').index('logId').getAll(IDBKeyRange.only(id)));
  return chunks.map((c) => c.text).join('');
}
async function deleteLog(id) {
  const db = await openDb();
  const tr = db.transaction(['logs', 'chunks'], 'readwrite');
  tr.objectStore('logs').delete(id);
  const keys = await reqResult(tr.objectStore('chunks').index('logId').getAllKeys(IDBKeyRange.only(id)));
  for (const k of keys) tr.objectStore('chunks').delete(k);
  await txDone(tr);
}
async function enforceRetention() {
  const logs = await listLogs();
  for (const old of logs.slice(MAX_LOG_FILES)) await deleteLog(old.id);
}

const logger = { cur: null, buf: [], lastSampleAt: 0, writing: Promise.resolve() };

function formatClock(date, withMs) {
  const base = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return withMs ? `${base}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}` : base;
}
function logFileName(date) {
  return `rovermems_${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
    + `_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.csv`;
}
// Kotlin の Float と同じ書き方（14 → "14.0"、0.56 → "0.56"）
function floatText(x, digits) {
  const v = Number(x.toFixed(digits));
  return Number.isInteger(v) ? v.toFixed(1) : String(v);
}
// 追加列の書式（Android版 DataLogger.kt の oneDecimal / hexByte と同じ）
function fixed(x, digits) {
  return x == null ? '' : x.toFixed(digits);
}
function hexByte(x) {
  return x == null ? '' : '0x' + x.toString(16).toUpperCase().padStart(2, '0');
}
// 実車のデータだけを記録する（デモは記録しない、Android版と同じ）
function logSample(d) {
  const now = new Date();
  if (!logger.cur) {
    logger.cur = { id: now.getTime(), name: logFileName(now), created: now.getTime(), updated: now.getTime(), size: 0 };
    logger.buf = [LOG_HEADER];
    log(`ログ記録開始 ${logger.cur.name}`);
    updateRecordingLine();
    updateGps();
  }
  logger.lastSampleAt = Date.now();
  logger.buf.push([
    formatClock(now, true), d.rpm, d.coolant, d.intake, floatText(d.tpsV, 2), d.map, d.iac,
    floatText(d.battery, 1), d.idleSwitch, d.closedLoop ?? '', d.lambdaMv ?? '',
    d.ambient, d.fuelTemp, fixed(d.throttleAngle, 1), fixed(d.afr, 1), d.parkNeutral,
    d.faults.coolant, d.faults.intake, d.faults.fuelPump, d.faults.throttle,
    d.idleDeviation, d.idleError ?? '', d.idleBase ?? '', fixed(d.ignition, 1), fixed(d.coilMs, 3),
    d.lambdaFreq ?? '', d.lambdaDuty ?? '', d.lambdaStatus ?? '', d.ltft ?? '', d.stft ?? '',
    d.canister ?? '', hexByte(d.dtc2), hexByte(d.dtc3), hexByte(d.dtc4), d.idleHot ?? '', d.idleSpeedOffset ?? '',
    hexByte(d.dtc0), hexByte(d.dtc1),
    d.crankshaftPos ?? '', d.advanceOffset ?? '',
    // GPS車速(km/h)。GPSを使う画面を出していない・電波が無い間は空欄（Android版ラボと同じ）
    gpsSpeedKmh == null ? '' : gpsSpeedKmh.toFixed(1),
    d.stepperLimit ?? '', d.iacFb ?? '',
    // ギア信号(0x80 offset 11)。Android版ラボと同じ列
    d.gearSignal ?? '',
    // 走った位置。設定がオフ・電波が無い間は空欄
    recordPosition && gpsPos ? gpsPos.lat.toFixed(6) : '', recordPosition && gpsPos ? gpsPos.lon.toFixed(6) : '',
  ].join(','));
}
// 車速だけ見る画面（接続なし）の記録。列はふだんのログと同じで、ECUの列は空欄。走った場所は残さない。
// 最後に位置の誤差(m)の列を足す。GPSが届くたびに1行（約1秒ごと）
function logSpeedOnly(coords) {
  const now = new Date();
  if (!logger.cur) {
    logger.cur = { id: now.getTime(), name: logFileName(now), created: now.getTime(), updated: now.getTime(), size: 0 };
    logger.buf = [LOG_HEADER + ',gpsAccuracy'];
    log(`ログ記録開始（車速だけ） ${logger.cur.name}`, false);
  }
  logger.lastSampleAt = Date.now();
  const names = LOG_HEADER.split(',');
  const row = names.map(() => '');
  row[0] = formatClock(now, true);
  row[names.indexOf('gpsSpeed')] = gpsSpeedKmh == null ? '' : gpsSpeedKmh.toFixed(1);
  row.push(coords.accuracy == null ? '' : coords.accuracy.toFixed(0));
  logger.buf.push(row.join(','));
}
function flushLog() {
  const cur = logger.cur;
  if (!cur || !logger.buf.length) return logger.writing;
  const text = logger.buf.join('\n') + '\n';
  logger.buf = [];
  cur.size += text.length;
  cur.updated = Date.now();
  const meta = { ...cur };
  logger.writing = logger.writing.then(async () => {
    const db = await openDb();
    const tr = db.transaction(['logs', 'chunks'], 'readwrite');
    tr.objectStore('logs').put(meta);
    tr.objectStore('chunks').add({ logId: meta.id, text });
    await txDone(tr);
  }).catch((e) => log(`✗ ログ保存失敗: ${e.message}`));
  return logger.writing;
}
function stopLogging() {
  if (!logger.cur) return;
  const name = logger.cur.name;
  flushLog();
  logger.cur = null;
  logger.writing = logger.writing.then(enforceRetention).catch(() => {});
  log(`ログ記録終了 ${name}`);
  updateRecordingLine();
  updateGps();
}
setInterval(() => {
  if (!logger.cur) return;
  flushLog();
  // 接続が30秒途切れたら記録を終える。セル中の一瞬の切断は同じファイルに続く
  if (Date.now() - logger.lastSampleAt > LOG_AUTO_STOP_AFTER_MS) stopLogging();
}, LOG_FLUSH_INTERVAL_MS);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushLog();
  else if (screen === 'speed' || ['connected', 'connecting', 'reconnecting', 'demo'].includes(state)) acquireWakeLock();
});
window.addEventListener('pagehide', () => { flushLog(); });

// =====================================================================
// 画面の状態
// =====================================================================

let state = 'idle'; // idle | connecting | connected | reconnecting | error | demo
let stateMessage = null; // 接続画面に出すメッセージ [キー, 値...]
let screen = 'connect'; // connect | live | actuator | logs | logchart
let mode = 'simple'; // simple | detail | charts | analog（接続したら前回の画面から。Android版 0.9.4 と同じ）
const MODES = ['simple', 'detail', 'charts', 'analog'];
function savedMode() { const m = store('lastMode'); return MODES.includes(m) ? m : 'simple'; }
// ラボ版: 起動時（接続した時）の画面。simple / analog / last=前回と同じ（Android版ラボ StartScreen と同じ）
function startMode() {
  const v = store('startScreen');
  if (v === 'simple' || v === 'analog') return v;
  return savedMode();
}
// アナログの「スタイル」: 文字盤(cream/black)とタコメーターの針(smooth/chrono)。端末に保存
let faceSkin = store('faceSkin') === 'black' ? 'black' : 'cream';
// タコメーターの針: smooth=なめらか / chronoOnly=クロノメトリック / chrono=クロノメトリック＋スパイ針
// （Android版ラボの SMOOTH / CHRONO / CHRONO_SPY。スタイル一覧の「クロノメトリック」はスパイ針つき）
let movement = ['chrono', 'chronoOnly'].includes(store('movement')) ? store('movement') : 'smooth';
let backStack = [];
let lastData = null;
let history = [];
// スピードメーターを足したので、前の保存とは別のキーに覚える（Android版ラボ phone_lab2 と同じ考え方）
let slots = (store('analogSlots2') || 'speed,rpm').split(',');
if (slots.length !== 2 || !slots.every((s) => DIALS[s]) || slots[0] === slots[1]) slots = ['speed', 'rpm'];
// スワイプで入れ替える「裏面」。毎回「表示していないものを順に取る」と⋮で選んだ並びに戻らないので覚えておく（11-20）
let otherSide = (store('analogOther2') || '').split(',');
if (otherSide.length !== 2 || !otherSide.every((s) => DIALS[s]) || otherSide[0] === otherSide[1] || otherSide.some((k) => slots.includes(k))) {
  otherSide = DIAL_ORDER.filter((k) => !slots.includes(k)).slice(0, 2);
}
// ラボ版: アナログ画面の上下反転（フロントガラスに映す用）。デジタル画面(HUD)の反転とは別に覚える
let analogMirror = store('analogMirror') === '1';
let hudOn = false; // デジタル画面(HUD)。アナログ画面の上下スワイプで出入りする（保存しない）
let hudMirror = store('hudMirror') === '1';

function isLive() { return ['connecting', 'connected', 'reconnecting', 'demo'].includes(state); }

// ---------- 画面表示用の「読み違い」除外（Android版 GlitchFilter.kt と同じ考え方・同じ数値） ----------
// MEMSの返事には誤り検出が無く、1回だけ値が化けることがある。ありえない値や急な飛びは1回だけ保留し、
// 次の読み取りは必ずそのまま通す（本当に続く異常は1回遅れるだけで表示される）。ログには生の値を残す。
const GLITCH_CONFIRM_MS = 1000; // 次の読み取りが来ないときは、この時間で保留した値を表示する
let glitchHeld = false;
let glitchTimer = null;
function isGlitch(last, now) {
  if (now.rpm > 8000 || now.coolant > 130 || now.intake > 130 || now.ignition > 60) return true;
  if (!last) return false;
  return Math.abs(now.rpm - last.rpm) > 1500 || Math.abs(now.coolant - last.coolant) > 15
    || Math.abs(now.intake - last.intake) > 15 || Math.abs(now.ignition - last.ignition) > 25;
}
function resetGlitchFilter() {
  clearTimeout(glitchTimer);
  glitchHeld = false;
}
function showData(d) {
  resetGlitchFilter();
  lastData = d;
  history.push(d);
  if (history.length > MAX_HISTORY_SIZE) history.shift();
  render();
}

function onData(d, record) {
  requestOpeningOnce();
  devOnData(d);
  if (record) logSample(d);
  clearTimeout(glitchTimer);
  if (!glitchHeld && isGlitch(lastData, d)) {
    glitchHeld = true;
    glitchTimer = setTimeout(() => showData(d), GLITCH_CONFIRM_MS);
    return;
  }
  showData(d);
}

function setState(next, message) {
  const wasLive = isLive();
  state = next;
  stateMessage = message || null;
  const live = isLive();
  if (live && !wasLive) {
    mode = startMode();
    hudOn = false;
    devResetSession();
    resetOpening();
    resetGlitchFilter();
    history = [];
    lastData = null;
    showScreen('live', false);
  }
  if (!live) {
    resetGlitchFilter();
    lastData = null;
    history = [];
    if (screen === 'live' || screen === 'actuator' || screen === 'learning' || screen === 'ignition') { backStack = []; showScreen('connect', false); }
  }
  updateGps();
  updateStateTexts();
  updateBar();
  render();
}
function updateStateTexts() {
  $('connectMsg').hidden = !stateMessage;
  $('connectMsg').textContent = stateMessage ? t(...stateMessage) : '';
  $('contactBox').hidden = !(state === 'error' && stateMessage);
  $('btnReconnect').hidden = !(state === 'error' && device);
  $('btnConnect').textContent = state === 'error' && device ? t('chooseOther') : t('connectBt');
  $('btnStop').textContent = state === 'demo' ? t('exitDemo') : t('disconnect');
  $('versionNote').textContent = t('version', APP_VERSION);
}

// ---------- 車速だけ見る（接続なし。別の車での確認用） ----------
function openSpeedCheck() {
  if (isLive()) return;
  if (logger.cur) stopLogging(); // 直前のECUのログと混ぜない
  gpsDenied = false;
  gpsTrip = null;
  acquireWakeLock();
  showScreen('speed');
}
function renderSpeedCheck() {
  $('speedValue').textContent = gpsSpeedKmh == null ? '--' : String(Math.round(gpsSpeedKmh));
  $('speedNote').textContent = gpsSpeedKmh != null ? ''
    : (!navigator.geolocation || gpsDenied) ? '位置情報の許可が必要です' : 'GPSを探しています';
}

function showScreen(name, pushBack = true) {
  if (screen === 'speed' && name !== 'speed') { // 車速だけの画面を閉じる。記録もここで終える
    screen = name;
    stopLogging();
    releaseWakeLock();
    pushBack = false;
  }
  if (pushBack && screen !== name) backStack.push(screen);
  if (name === 'ignition' && screen !== name) ignForget(); // 開くたびに最初から（Android版ラボと同じ）
  screen = name;
  const sections = {
    connect: 'viewConnect', live: 'viewLive', actuator: 'viewActuator', logs: 'viewLogs', logchart: 'viewLogChart', about: 'viewAbout',
    learning: 'viewLearning', ignition: 'viewIgnition', developer: 'viewDeveloper', speed: 'viewSpeed',
  };
  const analog = name === 'live' && mode === 'analog';
  const hud = analog && hudOn;
  for (const [key, id] of Object.entries(sections)) $(id).hidden = key !== name || analog;
  $('viewAnalog').hidden = !analog || hud;
  $('viewHud').hidden = !hud;
  document.body.classList.toggle('mode-analog', analog && !hud);
  document.body.classList.toggle('mode-hud', hud);
  document.body.classList.toggle('mode-speed', name === 'speed');
  $('viewAnalog').classList.toggle('mirror', analogMirror);
  $('btnMirror').classList.toggle('active', analogMirror);
  $('viewHud').classList.toggle('mirror', hudMirror);
  $('btnHudMirror').classList.toggle('active', hudMirror);
  if (analog && !hud) wakeControls();
  else $('styleMenu').hidden = true;
  if (hud) wakeHudControls();
  $('menu').hidden = true;
  if (name === 'logs') refreshLogList();
  if (name === 'actuator') renderDevTests();
  updateGps();
  updateBar();
  render();
  window.scrollTo(0, 0);
}
function goBack() {
  let prev = backStack.pop() || 'connect';
  if ((prev === 'live' || prev === 'actuator' || prev === 'learning' || prev === 'ignition') && !isLive()) prev = 'connect';
  showScreen(prev, false);
}
function setMode(next) {
  if (next !== 'analog') hudOn = false;
  mode = next;
  store('lastMode', next);
  showScreen('live', false);
}

function statusLabel() {
  switch (state) {
    case 'connecting': return [t('statusConnecting'), 'warn'];
    // 1.3/1.6は番号では見分けられないため、「1.3検出」とは出さず番号だけ表示する（Android版 0.9.2.1〜）
    case 'connected': return [t('statusConnected', ecuId ? t('idSuffix', ecuId) : ''), 'ok'];
    case 'reconnecting': return [t('statusReconnecting'), 'warn'];
    case 'demo': return [t('statusDemo'), 'demo'];
    default: return [t('statusDisconnected'), ''];
  }
}
function updateBar() {
  const title = $('barTitle');
  title.className = 'title';
  if (screen === 'live') {
    const [text, cls] = statusLabel();
    title.textContent = text;
    title.className = `title badge ${cls}`;
  } else {
    title.textContent = {
      connect: t('appTitle'), actuator: t('actuatorTitle'), logs: t('logsTitle'), logchart: logChart.name, about: t('aboutTitle'),
      learning: 'ECUの学習状態', ignition: '点火時期の補正（試験中）', developer: '開発者モード（公開しない版）',
    }[screen];
  }
  $('btnMenu').hidden = screen !== 'live';
  for (const b of $('menu').querySelectorAll('[data-mode]')) b.classList.toggle('active', b.dataset.mode === mode);
  const reconnecting = state === 'reconnecting' || state === 'error';
  $('btnAnalogReconnect').hidden = !reconnecting;
  $('btnHudReconnect').hidden = !reconnecting;
  // 空ぶかしはデモの時だけ（実車では何も起きないので）
  $('btnRev').hidden = state !== 'demo';
}

// ---------- 夜間モード（ボタンで切り替え） ----------
// iPhoneは自動調光で夜は画面そのものが暗くなり、時間帯で自動オンにすると二重に暗くなりすぎた
// （10-06 カイさん）。なのでiPhone版は自動ではオンにせず、ボタンを押した時だけ薄く暗くする
const AUTO_NIGHT = false;
let nightOverride = null;
function isAutoNight() {
  if (!AUTO_NIGHT) return false;
  const h = new Date().getHours();
  return h >= NIGHT_START_HOUR || h < NIGHT_END_HOUR;
}
function applyNight() {
  const night = nightOverride ?? isAutoNight();
  $('nightOverlay').hidden = !night;
  document.body.classList.toggle('night', night);
  for (const id of ['btnNight', 'btnNightAnalog']) $(id).textContent = night ? '☀️' : '🌙';
}
function toggleNight() {
  nightOverride = !(nightOverride ?? isAutoNight());
  applyNight();
}

// =====================================================================
// 描画
// =====================================================================

function dialAngle(dial, v) {
  const pts = dial.scale;
  const clamped = Math.min(Math.max(v, pts[0][0]), pts[pts.length - 1][0]);
  let i = 0;
  while (i < pts.length - 2 && clamped > pts[i + 1][0]) i++;
  const [v0, f0] = pts[i];
  const [v1, f1] = pts[i + 1];
  const frac = f0 + ((clamped - v0) / (v1 - v0 || 1)) * (f1 - f0);
  return DIAL_START_DEG + frac * DIAL_SWEEP_DEG;
}

function setupDials() {
  slots.forEach((key, slot) => {
    const dial = DIALS[key];
    const el = $(`gauge${slot}`);
    el.querySelector('.face').src = faceSrc(key);
    el.querySelector('.needle.main').src = needleSrc();
    el.classList.toggle('with-spy', usesSpy(key));
    el.style.setProperty('--nl', dial.needleScale || 1);
    const box = el.querySelector('.digital');
    box.classList.toggle('cover', !!dial.box.cover);
    box.style.top = `${dial.box.top * 100}%`;
    box.style.height = `${dial.box.h * 100}%`;
    box.style.width = `${dial.box.w * 100}%`;
    box.style.fontSize = `${dial.box.h * 80}cqw`;
    el.querySelector('.digital span').textContent = '--';
    resetNeedle(slot);
    el.style.setProperty('--rot', `${rot(dial, dial.min)}deg`);
    el.style.setProperty('--spy', `${rot(dial, dial.min)}deg`);
  });
}

// ---------- 針の動き（Android版 AnalogGauge.kt と同じ考え方・同じ数値） ----------
// なめらか: 新しい値まで0.15秒で追いかける。クロノメトリック(タコメーターだけ): 0.5秒ごとに区切って
// 一定の速さで飛ぶ＋スパイ針（最高値で2秒止まり、メインの針まで下がる）。
// 接続して最初のデータが届いたら、アナログ画面でオープニング（最小→最大→最小）を1回だけ動かす。
const NEEDLE_ANIMATION_MS = 150;
const CHRONO_CYCLE_MS = 500;
const CHRONO_FULLSCALE_PER_S = 1.3;
const SPY_HOLD_MS = 2000;
const SPY_SINK_DEG_PER_S = 270;
const OPENING_UP_MS = 1500;
const OPENING_DOWN_MS = 1500;
const OPENING_START_DELAY_MS = 800;
const SPY_GLIDE_MS = 900;
const SPY_PARK_RPM = 4000;

const needles = [{}, {}];
let lastChronoAt = 0;
let opening = null; // オープニング中なら { t0 }
let openingPending = false; // 最初のデータの後、アナログ画面を開いた時に1回動かす
let openingRequested = false;
let needleFrame = null;

function rot(dial, v) { return dialAngle(dial, v) - 270; }
function usesChrono(key) { return key === 'rpm' && movement !== 'smooth'; }
function usesSpy(key) { return key === 'rpm' && movement === 'chrono'; }
function resetNeedle(slot) {
  needles[slot] = { deg: null, from: 0, to: null, t0: 0, dur: 1, chrono: null, spy: null, lastPush: 0, lastFrame: 0, glideTo: null, glideFrom: 0, glideT0: 0 };
}
function resetOpening() {
  openingRequested = false;
  openingPending = false;
  opening = null;
  resetNeedle(0);
  resetNeedle(1);
}
function requestOpeningOnce() {
  if (openingRequested || !(state === 'connected' || state === 'demo')) return;
  openingRequested = true;
  const my = session;
  setTimeout(() => {
    if (my !== session) return;
    openingPending = true;
    startNeedles();
  }, OPENING_START_DELAY_MS);
}
function startNeedles() {
  if (needleFrame == null) needleFrame = requestAnimationFrame(needleLoop);
}
function needleLoop(now) {
  needleFrame = null;
  const d = lastData;
  if (!(screen === 'live' && mode === 'analog' && d)) return;
  if (openingPending && !opening) { openingPending = false; opening = { t0: now }; }
  let sweep = null; // オープニングの位置（0→1→0）
  if (opening) {
    const e = now - opening.t0;
    if (e < OPENING_UP_MS) sweep = e / OPENING_UP_MS;
    else if (e < OPENING_UP_MS + OPENING_DOWN_MS) sweep = 1 - (e - OPENING_UP_MS) / OPENING_DOWN_MS;
    else {
      opening = null;
      // 0に戻ったら、スパイ針はタコメーターの4000rpmへ滑らかに移り、あとは通常どおり
      slots.forEach((key, slot) => {
        if (key === 'rpm') Object.assign(needles[slot], { glideTo: rot(DIALS.rpm, SPY_PARK_RPM), glideT0: 0 });
      });
    }
  }
  const chronoTick = now - lastChronoAt >= CHRONO_CYCLE_MS;
  if (chronoTick) lastChronoAt = now;
  slots.forEach((key, slot) => {
    const dial = DIALS[key];
    const n = needles[slot];
    const value = dial.value(d);
    const chrono = usesChrono(key);
    if (n.chrono == null || chronoTick) n.chrono = value;
    if (sweep != null) {
      n.deg = rot(dial, dial.min + (dial.max - dial.min) * sweep);
      n.to = null;
    } else {
      const target = rot(dial, chrono ? n.chrono : value);
      if (n.deg == null) n.deg = target;
      if (n.to !== target) {
        n.from = n.deg;
        n.to = target;
        n.t0 = now;
        // クロノメトリックは動く距離に関係なく一定の速さ（小さな段差は一瞬、大きな段差だけ時間がかかる）
        n.dur = chrono
          ? Math.min(800, Math.max(15, (Math.abs(target - n.deg) / (DIAL_SWEEP_DEG * CHRONO_FULLSCALE_PER_S)) * 1000))
          : NEEDLE_ANIMATION_MS;
      }
      n.deg = n.from + (n.to - n.from) * Math.min(1, (now - n.t0) / n.dur);
    }
    if (chrono) {
      const dt = n.lastFrame ? (now - n.lastFrame) / 1000 : 0;
      if (n.spy == null) n.spy = n.deg;
      if (sweep != null) {
        n.spy = n.deg; // オープニング中はメインの針と一緒に動く
        n.lastPush = now;
        n.glideT0 = 0;
      } else if (n.glideTo != null) {
        if (!n.glideT0) { n.glideT0 = now; n.glideFrom = n.spy; }
        const t = Math.min(1, (now - n.glideT0) / SPY_GLIDE_MS);
        n.spy = n.glideFrom + (n.glideTo - n.glideFrom) * t * t * (3 - 2 * t);
        if (t >= 1) { n.glideTo = null; n.glideT0 = 0; n.lastPush = now; }
      } else if (n.deg > n.spy) {
        n.spy = n.deg;
        n.lastPush = now;
      } else if (now - n.lastPush > SPY_HOLD_MS && n.spy > n.deg) {
        n.spy = Math.max(n.deg, n.spy - SPY_SINK_DEG_PER_S * dt);
      }
    }
    n.lastFrame = now;
    const el = $(`gauge${slot}`);
    el.style.setProperty('--rot', `${n.deg}deg`);
    if (chrono) el.style.setProperty('--spy', `${n.spy}deg`);
  });
  needleFrame = requestAnimationFrame(needleLoop);
}

// ---------- スタイル（文字盤・タコメーターの針）。選んでも一覧は開いたまま（Android版と同じ） ----------
function buildStyleMenu() {
  const menu = $('styleMenu');
  menu.innerHTML = '';
  const head = (key) => {
    const h = document.createElement('div');
    h.className = 'head';
    h.textContent = t(key);
    menu.append(h);
  };
  const item = (label, on, choose) => {
    const b = document.createElement('button');
    b.textContent = (on ? '● ' : '○ ') + label;
    b.addEventListener('click', (e) => { e.stopPropagation(); choose(); buildStyleMenu(); });
    menu.append(b);
  };
  head('styleFace');
  item(t('faceCream'), faceSkin === 'cream', () => setFaceSkin('cream'));
  item(t('faceBlack'), faceSkin === 'black', () => setFaceSkin('black'));
  menu.append(document.createElement('hr'));
  head('styleNeedle');
  item(t('needleSmooth'), movement === 'smooth', () => setMovement('smooth'));
  item(t('needleChrono'), movement !== 'smooth', () => setMovement('chrono'));
}
function setFaceSkin(v) { faceSkin = v; store('faceSkin', v); setupDials(); render(); }
function setMovement(v) { movement = v; store('movement', v); setupDials(); render(); }

// 操作ボタンは普段は薄く、画面を触った時だけ4秒はっきり見せる
let ctrlTimer = null;
function wakeControls() {
  $('viewAnalog').classList.remove('dim');
  clearTimeout(ctrlTimer);
  ctrlTimer = setTimeout(() => $('viewAnalog').classList.add('dim'), 4000);
}
function saveSlots() {
  store('analogSlots2', slots.join(','));
  store('analogOther2', otherSide.join(','));
  setupDials();
  updateGps();
  render();
}
// 背景スワイプ: 表と裏（覚えておいた2つ）を丸ごと入れ替える（A面/B面）
function flipDials() {
  [slots, otherSide] = [otherSide, slots];
  saveSlots();
}
// ⋮ボタン: その枠に表示するメーターを選ぶ（もう一方の枠に出ていれば入れ替え）
function pickDial(slot) {
  const box = $('pickOptions');
  box.innerHTML = '';
  for (const key of DIAL_ORDER) {
    const b = document.createElement('button');
    b.textContent = tx((DIALS[key].label) || METRICS[key].label);
    if (slots[slot] === key) b.className = 'current';
    b.addEventListener('click', () => {
      const other = 1 - slot;
      const prev = slots[slot];
      if (slots[other] === key) slots[other] = prev;
      // 裏面に入っていたメーターを表に出したら、代わりに外れたメーターを裏面に入れる（重複させない）
      const i = otherSide.indexOf(key);
      if (i >= 0) otherSide[i] = prev;
      slots[slot] = key;
      $('pickDialog').close();
      saveSlots();
    });
    box.appendChild(b);
  }
  $('pickDialog').showModal();
}

function hasFault(d) { return FAULTS.some((f) => d.faults[f.key]); }

// 詳細画面（DetailedDataList と同じ並び・文言）
function detailRows(d) {
  const onOff = (b) => (b == null ? '--' : b ? t('enabled') : t('disabled'));
  const num = (v, digits, unit) => (v == null ? '--' : `${digits == null ? v : v.toFixed(digits)}${unit || ''}`);
  const L = (ja, en) => (lang === 'en' ? en : ja);
  return [
    [L('回転数', 'Engine Speed'), `${d.rpm} rpm`, 'rpm'],
    [L('水温', 'Coolant Temp'), `${d.coolant} °C`, 'coolant'],
    [L('吸気温度', 'Intake Air Temp'), `${d.intake} °C`, 'intake'],
    ['MAP', `${d.map} kPa`, 'map'],
    [L('スロットル電圧', 'Throttle Voltage'), `${d.tpsV.toFixed(2)} V`, 'throttleV'],
    [L('スロットル開度', 'Throttle Angle'), num(d.throttleAngle, 0, ' °'), 'throttleAngle'],
    [L('アイドル回転偏差', 'Idle Speed Deviation'), `${d.idleDeviation}`, 'idleDev'],
    [L('ラムダ電圧', 'Lambda Voltage'), num(d.lambdaMv, null, ' mV'), 'lambda'],
    [L('IACポジション', 'IAC Position'), `${d.iac}`, 'iac'],
    [L('バッテリー電圧', 'Battery Voltage'), `${d.battery.toFixed(2)} V`, 'battery'],
    // ラムダセンサー周波数・デューティ比（常に255）と空燃比（実車で14.6固定）は出さない。ログには残す
    [L('ラムダセンサー状態', 'Lambda Sensor Status'), onOff(d.lambdaStatus), 'lambdaStatus'],
    [L('クローズドループ', 'Closed Loop'), onOff(d.closedLoop), 'closedLoop'],
    [L('アイドルベース位置', 'Idle Base Position'), num(d.idleBase), 'idleBase'],
    [L('アイドルエラー', 'Idle Error'), num(d.idleError), 'idleError'],
    [L('点火進角', 'Ign. Advance'), `${d.ignition.toFixed(1)} °`, 'ignition'],
    [L('燃料トリム(長期)', 'Fuel Trim (Long)'), d.ltft == null ? '--' : signed(d.ltft), 'trimLong'],
    [L('燃料トリム(短期)', 'Fuel Trim (Short)'), d.stft == null ? '--' : signed(d.stft), 'trimShort'],
    // MEMSFCRのサイトでは未使用とあるが、実車（10-05）では0〜80で動いていた
    [L('キャニスターパージデューティ比', 'Canister Purge Duty Cycle'), num(d.canister), 'canister'],
    [L('アクセルペダルスイッチ', 'Accelerator Pedal Switch'), d.idleSwitch ? 'ON' : 'OFF', 'idleSwitch'],
    // パーキング/ニュートラル(offset 12)は実車で常にONだったため、ギア信号(offset 11)を表示する(12-10)
    [L('ギア信号', 'Gear Signal'), d.gearSignal ? 'ON' : 'OFF', 'gearSignal'],
    [L('コイル時間', 'Coil Time'), `${Math.round(d.coilMs * 1000)} µs`, 'coil'],
  ];
}

// 「？」の説明を出す（シンプル画面のカード・詳細画面の行で共通のダイアログ）
function showHelp(title, text, range) {
  $('infoTitle').textContent = title;
  $('infoDesc').textContent = text;
  $('infoRange').textContent = range || '';
  $('infoRange').hidden = !range;
  $('infoDialog').showModal();
}
function helpButton(onClick) {
  const b = document.createElement('button');
  b.className = 'info';
  b.textContent = '？';
  b.addEventListener('click', onClick);
  return b;
}

// rows: [項目名, 値, 説明のキー(HELP)] 。説明のキーがあれば項目名の横に「？」を付ける
function fillTable(table, rows) {
  if (table.rows.length !== rows.length) {
    table.innerHTML = '';
    for (let i = 0; i < rows.length; i++) table.insertRow().append(document.createElement('td'), document.createElement('td'));
  }
  rows.forEach(([label, value, help], i) => {
    const [a, b] = table.rows[i].cells;
    if (a.dataset.label !== label) {
      a.dataset.label = label;
      a.textContent = label;
      if (help) a.append(helpButton(() => showHelp(label, tx(HELP[help]))));
    }
    if (typeof value === 'string') {
      if (b.textContent !== value) b.textContent = value;
    } else {
      b.replaceChildren(value);
    }
  });
}
function faultCell(isFaulty) {
  const span = document.createElement('span');
  span.className = 'fault-cell';
  const lamp = document.createElement('i');
  lamp.className = 'fault-lamp' + (isFaulty ? ' on' : '');
  span.append(isFaulty ? t('faultError') : t('faultNormal'), lamp);
  return span;
}

// 折れ線グラフ（LineChart.kt と同じく、最小・中間・最大の目盛り＋必要なら時刻）
function drawLineChart(canvas, values, timeLabels) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const css = getComputedStyle(document.documentElement);
  const lineColor = css.getPropertyValue('--accent').trim();
  const muted = css.getPropertyValue('--muted').trim();
  const clean = values.filter((v) => v != null && !Number.isNaN(v));
  if (clean.length < 2) return;
  const timeStrip = timeLabels && timeLabels.length ? 20 : 0;
  const plotH = h - timeStrip;
  let min = Infinity;
  let max = -Infinity;
  for (const v of clean) { if (v < min) min = v; if (v > max) max = v; }
  const range = max - min > 0.0001 ? max - min : 1;
  const axisW = 46;
  const chartW = w - axisW;
  const stepX = chartW / (values.length - 1);
  ctx.font = '11px -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  for (const f of [0, 0.5, 1]) {
    const y = plotH - f * (plotH - 2) - 1;
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.3;
    ctx.beginPath(); ctx.moveTo(axisW, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = muted;
    const v = min + f * range;
    ctx.fillText(Number.isInteger(v) ? String(v) : v.toFixed(1), 2, Math.min(Math.max(y, 7), plotH - 6));
  }
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  let started = false;
  values.forEach((v, i) => {
    if (v == null || Number.isNaN(v)) return;
    const x = axisW + i * stepX;
    const y = plotH - ((v - min) / range) * (plotH - 2) - 1;
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  });
  ctx.stroke();
  if (timeStrip) {
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    timeLabels.forEach((label, i) => {
      const f = timeLabels.length > 1 ? i / (timeLabels.length - 1) : 0;
      const x = Math.min(Math.max(axisW + f * chartW, axisW + 16), w - 16);
      ctx.fillText(label, x, plotH + timeStrip * 0.6);
    });
    ctx.textAlign = 'left';
  }
}
function makeChartCard(label, withTime) {
  const card = document.createElement('div');
  card.className = 'chart-card';
  const l = document.createElement('div');
  l.className = 'label';
  l.textContent = label;
  const canvas = document.createElement('canvas');
  if (withTime) canvas.className = 'with-time';
  card.append(l, canvas);
  return { card, canvas };
}

let liveChartCanvases = [];
function render() {
  const d = lastData;
  updateActuatorAvailability(d);
  if (screen === 'learning') { renderLearning(d); return; }
  if (screen === 'ignition') { renderIgnition(d); return; }
  if (screen === 'developer') { renderDeveloper(); return; }
  if (screen === 'speed') { renderSpeedCheck(); return; }
  if (screen !== 'live') return;

  if (mode === 'analog' && hudOn) {
    if (d) drawHud(d);
    return;
  }
  if (mode === 'analog') {
    $('analogWaiting').hidden = !!d;
    $('dials').style.visibility = d ? '' : 'hidden';
    if (!d) return;
    slots.forEach((key, slot) => {
      $(`gauge${slot}`).querySelector('.digital span').textContent = DIALS[key].text(d);
    });
    startNeedles();
    for (const lamp of $('lamps').children) lamp.classList.toggle('on', d.faults[lamp.dataset.fault]);
    return;
  }

  updateRecordingLine();
  $('waiting').hidden = !!d;
  $('banner').hidden = !d;
  $('panelSimple').hidden = !d || mode !== 'simple';
  $('panelDetail').hidden = !d || mode !== 'detail';
  $('panelCharts').hidden = !d || mode !== 'charts';
  if (!d) return;
  const bad = hasFault(d);
  $('banner').textContent = bad ? t('faultBannerNg') : t('faultBannerOk');
  $('banner').className = 'banner' + (bad ? ' ng' : '');

  if (mode === 'simple') {
    for (const el of $('cards').querySelectorAll('.v')) el.textContent = METRICS[el.dataset.metric].fmt(d);
    for (const lamp of $('simpleLamps').children) lamp.classList.toggle('on', d.faults[lamp.dataset.fault]);
  } else if (mode === 'detail') {
    fillTable($('detailRows'), detailRows(d));
    fillTable($('faultRows'), FAULTS.map((f) => [tx(f.label), faultCell(d.faults[f.key])]));
  } else if (mode === 'charts') {
    $('chartsWaiting').hidden = history.length >= 2;
    $('liveCharts').hidden = history.length < 2;
    if (history.length >= 2) {
      LIVE_CHARTS.forEach((c, i) => drawLineChart(liveChartCanvases[i], history.map(c.value)));
    }
  }
}

function updateRecordingLine() {
  const line = $('recordingLine');
  line.hidden = !logger.cur;
  if (!logger.cur) return;
  let text = t('recording');
  // GPSが取れていない時はその理由、位置を残している時はそのことを出す
  const gps = !gpsPos ? t(gpsDenied ? 'hudGpsOff' : 'hudGpsSearching') : recordPosition ? t('posOk') : '';
  if (gps) text += ` ／ ${gps}`;
  if (line.textContent !== text) line.textContent = text;
}
let liveMsgTimer = null;
function showLiveMessage(text) {
  $('liveMsg').textContent = text;
  $('liveMsg').hidden = false;
  clearTimeout(liveMsgTimer);
  liveMsgTimer = setTimeout(() => { $('liveMsg').hidden = true; }, 2000);
}

// ---------- 部品テスト ----------
let actResultTimer = null;
function showActuatorResult(text, ok) {
  const el = $('actResult');
  el.textContent = text;
  el.className = 'act-result ' + (ok ? 'ok' : 'ng');
  el.hidden = false;
  clearTimeout(actResultTimer);
  actResultTimer = setTimeout(() => { el.hidden = true; }, 2000);
}
// 安全のため、回転数0（エンジン停止）を確認できた時だけ部品テストを押せる（Android版と同じ）
function updateActuatorAvailability(d) {
  const canTest = d != null && d.rpm === 0;
  const status = $('actStatus');
  status.textContent = canTest ? t('canTest') : t('cannotTest');
  status.className = 'act-status ' + (canTest ? 'ok' : 'ng');
  for (const b of document.querySelectorAll('.act-btn')) b.disabled = !canTest || b.dataset.unsupported === '1';
}

// ---------- ログ一覧・ログのグラフ ----------
const logChart = { name: '', meta: null };
async function refreshLogList() {
  if (logger.cur) await flushLog();
  let logs = [];
  try {
    logs = await listLogs();
  } catch (e) {
    log(`✗ ログ一覧の読み込み失敗: ${e.message}`);
  }
  const list = $('logList');
  list.innerHTML = '';
  $('logsEmpty').hidden = logs.length > 0;
  for (const meta of logs) {
    const item = document.createElement('div');
    item.className = 'log-item';
    const created = new Date(meta.created);
    const dateText = `${created.getFullYear()}/${pad(created.getMonth() + 1)}/${pad(created.getDate())} ${formatClock(created)}`;
    const recording = logger.cur && logger.cur.id === meta.id;
    item.innerHTML = '<div class="name"></div><div class="meta"></div><div class="actions"></div>';
    item.querySelector('.name').textContent = meta.name;
    item.querySelector('.meta').textContent = `${dateText} ・ ${(meta.size / 1024).toFixed(1)} KB${recording ? ` ・ ${t('recordingTag')}` : ''}`;
    const actions = item.querySelector('.actions');
    const add = (text, fn, cls) => {
      const b = document.createElement('button');
      b.textContent = text;
      if (cls) b.className = cls;
      b.addEventListener('click', fn);
      actions.append(b);
      return b;
    };
    add(t('viewChart'), () => openLogChart(meta));
    // ラボ版だけ: ログ解析のウェブページを、このログを読み込んだ状態で開く
    add(t('analyze'), () => openInAnalyzer(meta));
    add(t('share'), () => shareLog(meta));
    const del = add(t('delete'), async () => {
      if (!confirm(t('deleteConfirm', meta.name))) return;
      await deleteLog(meta.id);
      refreshLogList();
    }, 'danger');
    if (recording) del.disabled = true;
    list.append(item);
  }
}

async function shareLog(meta) {
  if (logger.cur && logger.cur.id === meta.id) await flushLog();
  const text = await readLogText(meta.id);
  const file = new File([text], meta.name, { type: 'text/csv' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: meta.name });
      return;
    }
  } catch (e) {
    if (e.name === 'AbortError') return; // 共有画面を閉じただけ
    log(`共有できなかったのでダウンロードに切り替え: ${e.message}`);
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = meta.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// LogFileParser.kt と同じ: 数値の列だけを、時刻つきで取り出す
function parseLogCsv(text) {
  let header = null;
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('#')) header = line.slice(1).split(',');
    else if (header && line.trim()) rows.push(line.split(','));
  }
  if (!header) return [];
  const timeIndex = header.indexOf('time');
  // 時刻だけで日付が無いので、深夜0時をまたいだら+24時間して単調増加にする
  let dayOffset = 0;
  let last = -1;
  const stamps = rows.map((row) => {
    const m = /^(\d+):(\d+):(\d+)(?:\.(\d+))?$/.exec(row[timeIndex] || '');
    if (!m) return null;
    const raw = ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 + +(m[4] || 0);
    if (last >= 0 && raw + dayOffset < last) dayOffset += 86400000;
    last = raw + dayOffset;
    return last;
  });
  const series = [];
  for (const [name, label] of LOG_COLUMNS) {
    const col = header.indexOf(name);
    if (col < 0) continue;
    const values = [];
    const times = [];
    rows.forEach((row, i) => {
      const v = parseFloat(row[col]);
      if (!Number.isNaN(v) && stamps[i] != null) { values.push(v); times.push(stamps[i]); }
    });
    if (values.length) series.push({ label, values, times });
  }
  return series;
}
// 時刻の目盛りは開始・中間2点・終了の4点（LogChartScreen.kt と同じ）
function timeAxisLabels(times) {
  if (times.length < 2) return [];
  return [0, 1, 2, 3].map((i) => {
    const ms = times[Math.floor((i / 3) * (times.length - 1))] % 86400000;
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}`;
  });
}
async function openLogChart(meta, pushBack = true) {
  logChart.name = meta.name;
  logChart.meta = meta;
  if (screen !== 'logchart') showScreen('logchart', pushBack);
  $('logChartMsg').textContent = t('loading');
  $('logChartMsg').hidden = false;
  $('logCharts').innerHTML = '';
  if (logger.cur && logger.cur.id === meta.id) await flushLog();
  const series = parseLogCsv(await readLogText(meta.id));
  if (!series.length) {
    $('logChartMsg').textContent = t('noChartData');
    return;
  }
  $('logChartMsg').hidden = true;
  const drawn = series.map((s) => {
    const { card, canvas } = makeChartCard(tx(s.label), true);
    $('logCharts').append(card);
    return { s, canvas };
  });
  for (const { s, canvas } of drawn) drawLineChart(canvas, s.values, timeAxisLabels(s.times));
}

// ---------- 時計 ----------
function tickClock() { $('clock').textContent = $('hudClock').textContent = formatClock(new Date()); }

// =====================================================================
// 画面の部品を組み立てる（言語を切り替えたら作り直す）
// =====================================================================

function buildDynamicParts() {
  // シンプル画面のカード
  $('cards').innerHTML = '';
  for (const [key, m] of Object.entries(METRICS)) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `<div class="head"><span></span><button class="info">？</button></div><div class="v" data-metric="${key}">--</div>`;
    card.querySelector('.head span').textContent = tx(m.label);
    card.querySelector('.info').addEventListener('click', () => showHelp(tx(m.label), tx(m.desc), tx(m.range)));
    $('cards').appendChild(card);
  }
  // シンプル画面のカードの下: センサーエラー表示灯（Android版 SimpleFaultIndicators と同じ）
  $('simpleLamps').innerHTML = '';
  for (const f of FAULTS) {
    const lamp = document.createElement('span');
    lamp.className = 'slamp';
    lamp.dataset.fault = f.key;
    lamp.textContent = `${f.icon}${tx(f.lamp)}`;
    $('simpleLamps').appendChild(lamp);
  }
  // グラフ画面
  $('liveCharts').innerHTML = '';
  liveChartCanvases = LIVE_CHARTS.map((c) => {
    const { card, canvas } = makeChartCard(tx(c.label), false);
    $('liveCharts').append(card);
    return canvas;
  });
  // アナログ画面のエラーランプ
  $('lamps').innerHTML = '';
  for (const f of FAULTS) {
    const lamp = document.createElement('span');
    lamp.className = 'lamp';
    lamp.dataset.fault = f.key;
    lamp.title = tx(f.lamp);
    lamp.textContent = f.icon;
    $('lamps').appendChild(lamp);
  }
  // 部品テストの行
  $('actRows').innerHTML = '';
  for (const a of ACTUATORS) {
    const row = document.createElement('div');
    row.className = 'act-row';
    const name = document.createElement('div');
    name.className = 'act-name';
    name.textContent = tx(a.label);
    if (a.unsupported) {
      const note = document.createElement('small');
      note.textContent = t('fanNote');
      name.append(note);
    }
    const buttons = document.createElement('div');
    buttons.className = 'act-buttons';
    const addButton = (text, cmd) => {
      const b = document.createElement('button');
      b.className = 'primary act-btn';
      b.textContent = text;
      if (a.unsupported) b.dataset.unsupported = '1';
      b.addEventListener('click', async () => {
        // ラボ版の開発者モード: 押す前と2秒後の故障バイトを並べて残す（Android版ラボと同じ）
        const recording = devEnabled;
        const before = recording && lastData ? dtcBytes(lastData) : null;
        const ok = await queueCommand(cmd, `${a.label.ja} ${text}`);
        showActuatorResult(t(ok ? 'actDone' : 'actFailed', tx(a.label)), ok);
        if (recording) {
          setTimeout(() => devAddTest({
            time: Date.now(), name: `${a.label.ja} ${text}`, success: ok, before,
            after: lastData ? dtcBytes(lastData) : null,
          }), 2000);
        }
      });
      buttons.append(b);
    };
    if (a.off == null) {
      addButton(t('runTest'), a.on);
    } else {
      addButton('ON', a.on);
      addButton('OFF', a.off);
    }
    row.append(name, buttons);
    $('actRows').appendChild(row);
  }
}

// 言語を反映（接続中でもBluetoothは切らずに、画面の文字だけ入れ替える）
function applyLanguage() {
  document.documentElement.lang = lang;
  document.title = t('appTitle');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  $('btnLang').textContent = t('langToggle');
  if (!navigator.bluetooth) {
    $('supportNote').innerHTML = '';
    const span = document.createElement('span');
    span.className = 'ng';
    span.textContent = t('noBluetooth');
    $('supportNote').append(span);
  }
  if (lastRate) $('rateNote').textContent = t('rate', lastRate);
  buildDynamicParts();
  updateStateTexts();
  updateRecordingLine();
  updateBar();
  render();
  if (screen === 'logs') refreshLogList();
  if (screen === 'logchart' && logChart.meta) openLogChart(logChart.meta, false);
}
function toggleLanguage() {
  lang = lang === 'ja' ? 'en' : 'ja';
  store('lang', lang);
  applyLanguage();
}

function wireUi() {
  $('btnConnect').addEventListener('click', chooseDeviceAndConnect);
  $('btnReconnect').addEventListener('click', () => { if (device) runBle(); });
  $('btnDemo').addEventListener('click', startDemo);
  $('btnOpenLogs').addEventListener('click', () => showScreen('logs'));
  $('btnOpenAbout').addEventListener('click', () => showScreen('about'));
  $('btnSpeedCheck').addEventListener('click', openSpeedCheck);
  for (const a of document.querySelectorAll('[data-contact]')) a.addEventListener('click', openContactForm);
  $('btnStop').addEventListener('click', () => { log('切断ボタン'); stopAll(); });
  $('btnLang').addEventListener('click', toggleLanguage);
  $('btnNight').addEventListener('click', toggleNight);
  $('btnNightAnalog').addEventListener('click', toggleNight);
  $('btnMenu').addEventListener('click', (e) => { e.stopPropagation(); $('menu').hidden = !$('menu').hidden; });
  document.addEventListener('click', (e) => { if (!$('menu').contains(e.target)) $('menu').hidden = true; });
  for (const b of $('menu').querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
  for (const b of $('menu').querySelectorAll('[data-go]')) b.addEventListener('click', () => showScreen(b.dataset.go));
  for (const b of document.querySelectorAll('[data-back]')) b.addEventListener('click', goBack);
  $('btnAnalogBack').addEventListener('click', () => setMode('simple'));
  // Android版ラボと同じ「デジタル」。アナログの上下スワイプで出る画面を直接開く
  $('menuDigital').addEventListener('click', () => { setMode('analog'); enterHud(); });
  $('btnRev').addEventListener('click', () => { demoRevAt = performance.now(); });
  $('btnStyle').addEventListener('click', (e) => {
    e.stopPropagation();
    buildStyleMenu();
    $('styleMenu').hidden = !$('styleMenu').hidden;
  });
  document.addEventListener('click', (e) => { if (!$('styleMenu').contains(e.target)) $('styleMenu').hidden = true; });
  $('viewAnalog').addEventListener('pointerdown', wakeControls, { capture: true });
  $('btnFaultHelp').addEventListener('click', () => showHelp(t('faultSection'), tx(HELP.faults)));
  $('btnAnalogReconnect').addEventListener('click', reconnectNow);
  $('btnHudReconnect').addEventListener('click', reconnectNow);
  for (const b of document.querySelectorAll('.pick')) b.addEventListener('click', () => pickDial(Number(b.dataset.slot)));
  // 木目の背景を左右にスワイプすると、表示中でない2つのメーターに入れ替え
  // （メーター自体は誤タッチで切り替わらないよう対象外。Android版と同じ）
  // 上下にスワイプするとデジタル画面(HUD)へ。横と縦、大きく動いた方の操作だけにする（Android版ラボと同じ）
  let swipeStart = null;
  $('viewAnalog').addEventListener('pointerdown', (e) => {
    swipeStart = e.target.closest('.gauge, button, .style-menu') ? null : { x: e.clientX, y: e.clientY };
  });
  $('viewAnalog').addEventListener('pointerup', (e) => {
    if (swipeStart == null) return;
    const dx = e.clientX - swipeStart.x;
    const dy = e.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (Math.abs(dx) >= SWIPE_THRESHOLD_PX) flipDials();
    } else if (Math.abs(dy) >= SWIPE_THRESHOLD_PX) {
      enterHud();
    }
  });
  $('viewAnalog').addEventListener('pointercancel', () => { swipeStart = null; });
  $('btnMirror').addEventListener('click', () => {
    analogMirror = !analogMirror;
    store('analogMirror', analogMirror ? '1' : '0');
    showScreen('live', false);
  });
  wireHud();
  wireLabSettings();
  wireDeveloper();
  $('btnClearFaults').addEventListener('click', async () => {
    const btn = $('btnClearFaults');
    btn.disabled = true;
    const ok = await queueCommand(CMD.CLEAR_FAULTS, 'エラークリア');
    btn.disabled = false;
    showLiveMessage(ok ? t('clearOk') : t('clearNg'));
  });
  $('btnRefreshLogs').addEventListener('click', refreshLogList);
  $('optRaw').addEventListener('change', (e) => { rawLogging = e.target.checked; });
  $('diag').addEventListener('toggle', () => {
    if ($('diag').open) {
      $('log').textContent = logLines.slice(-500).join('\n') + '\n';
      $('log').scrollTop = $('log').scrollHeight;
    }
  });
  $('btnCopyLog').addEventListener('click', async () => {
    const text = `${navigator.userAgent}\n${logLines.join('\n')}`;
    const btn = $('btnCopyLog');
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = t('copied');
    } catch (e) {
      const range = document.createRange();
      range.selectNodeContents($('log'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      btn.textContent = t('selected');
    }
    setTimeout(() => { btn.textContent = t('copyLog'); }, 2500);
  });
  $('btnClearLog').addEventListener('click', () => { logLines.length = 0; contactLines.length = 0; $('log').textContent = ''; });
  window.addEventListener('resize', () => render());
}

function init() {
  setupDials();
  wireUi();
  applyNight();
  setInterval(() => { if (nightOverride == null) applyNight(); }, 60000);
  tickClock();
  setInterval(tickClock, 1000);
  if (!navigator.bluetooth) $('btnConnect').disabled = true;
  applyLanguage();
  setState('idle');
  log('ページ読み込み');
}


// =====================================================================
// ラボ版: ECUの学習状態（Android版ラボ LearningScreen.kt と同じ基準・文言）
//  - 燃料トリム ±10/±25: MEMSFCRの燃料トリム解説記事（ログ解析ツールと同じ）
//  - アイドルベース 暖機後55以下・冷間45以上、Idle Hot 10〜55、ステップモーター限界の目安100未満、
//    暖機78℃、アイドル1300rpm以下: MEMSFCRのコード
//  - 故障の一覧は置かない（シンプル・詳細画面で見られるため。12-08カイさん判断）
// =====================================================================
const LEARN = { WARM_C: 78, MAX_IDLE_RPM: 1300, TRIM_OK: 10, TRIM_BAD: 25, BASE_MAX_WARM: 55, BASE_MIN_COLD: 45, HOT_MIN: 10, HOT_MAX: 55, STEPPER_MAX: 100 };
let learnBefore = null;   // 初期化した時点の値
let learnMessage = null;
let learnRunning = false;

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function learnSnapshot(d) { return { trim: d.ltft, base: d.idleBase, hot: d.idleHot, stepper: d.stepperLimit }; }
function levelHtml(level, text) {
  const [mark, cls] = { ok: ['● 正常', 'learn-ok'], warn: ['● 要注意', 'learn-warn'], bad: ['● 異常', 'learn-bad'], unknown: ['● 判定できません', 'learn-unknown'] }[level];
  return `<p class="learn-level"><b class="${cls}">${mark}</b>${esc(text)}</p>`;
}
function noteHtml(text) { return `<p class="learn-note">${esc(text)}</p>`; }
function fmtSigned(v) { return v == null ? '--' : signed(v); }

function renderLearning(d) {
  const body = $('learnBody');
  if (!d) { body.innerHTML = `<p class="waiting">${esc(t('waiting'))}</p>`; updateResetCard(d); return; }
  const warm = d.coolant >= LEARN.WARM_C;
  // アイドル判定は回転数だけで行う(12-10)。offset 10は「アクセルペダルスイッチ」で、ミニSPiの実車では踏むと1・離すと0(12-11)
  const idling = d.rpm > 0 && d.rpm <= LEARN.MAX_IDLE_RPM;
  const has7d = d.ltft != null;
  let h = '';

  // 今の状態
  h += '<div class="learn-card"><h2>今の状態</h2>';
  h += `<p>エンジン: ${d.rpm === 0 ? '停止中' : `${d.rpm} rpm`} ／ 水温: ${d.coolant}℃</p>`;
  h += warm && idling ? levelHtml('ok', '暖機後のアイドリング中なので、下の判定がすべて使えます')
    : levelHtml('unknown', `正しく判定するには、水温${LEARN.WARM_C}℃以上でアイドリングしてください`);
  h += noteHtml('ECUは走りながら少しずつ「学習」して、燃料やアイドリングの調整量を覚えています。その覚えている量を表示します。');
  h += '</div>';

  // ① 燃料の学習
  h += '<div class="learn-card"><h2>① 燃料の学習（長期燃料トリム）</h2>';
  h += `<p class="big">今の値: ${fmtSigned(d.ltft)}</p>`;
  if (!has7d) {
    h += levelHtml('unknown', 'ECUがこの項目に答えていません');
  } else {
    const t0 = d.ltft, a = Math.abs(t0);
    const level = a > LEARN.TRIM_BAD ? 'bad' : a > LEARN.TRIM_OK ? 'warn' : 'ok';
    const meaning = t0 > 0 ? `ECUは「燃料が薄くなりがち」と覚えて、燃料を${signed(t0)}足しています。`
      : t0 < 0 ? `ECUは「燃料が濃くなりがち」と覚えて、燃料を${t0}減らしています。`
        : 'ECUは燃料をほとんど足し引きしていません。';
    h += levelHtml(level, meaning);
    if (level === 'ok') h += noteHtml(`±${LEARN.TRIM_OK}以内は普通の範囲です。`);
    else h += noteHtml(t0 > 0
      ? '考えられる原因: 吸気の空気漏れ（負圧ホースの切れ・ガスケット）、燃圧が低い、インジェクターの詰まり、O2センサーのずれ。アイドルだけ高く2000rpmで普通に戻るなら、空気漏れの可能性があります。'
      : '考えられる原因: 燃圧が高い、インジェクターの漏れ、水温センサーが実際より低く伝えている、O2センサーのずれ。');
  }
  h += noteHtml(`目安: ±${LEARN.TRIM_OK}以内=普通／±${LEARN.TRIM_OK}〜${LEARN.TRIM_BAD}=調べた方がよい／±${LEARN.TRIM_BAD}超=明らかな異常（MEMSFCRの解説記事より）`);
  h += '</div>';

  // ② アイドリングの学習
  h += '<div class="learn-card"><h2>② アイドリングの学習</h2>';
  h += `<p class="item">アイドルベース位置: ${d.idleBase ?? '--'}</p>`;
  let base = 'unknown', baseText = 'アイドリング中に判定します。';
  if (idling && d.idleBase != null) {
    if (warm && d.idleBase > LEARN.BASE_MAX_WARM) { base = 'warn'; baseText = '暖まっているのに基準が高め（空気を多く入れる側）です。'; }
    else if (!warm && d.idleBase < LEARN.BASE_MIN_COLD) { base = 'warn'; baseText = '冷えているのに基準が低め（空気が少ない側）です。'; }
    else { base = 'ok'; baseText = 'アイドリングの空気の量の基準を、水温に合った位置で覚えています。'; }
  }
  h += levelHtml(base, baseText);
  h += noteHtml('冷えている時は100以上、暖まると50以下に下がるのが普通です。');

  h += `<p class="item">暖機後のアイドル調整量（Idle Hot）: ${d.idleHot ?? '--'}</p>`;
  if (!(warm && idling)) h += levelHtml('unknown', '暖機後のアイドリング中に判定します。');
  else if (d.idleHot < LEARN.HOT_MIN || d.idleHot > LEARN.HOT_MAX) h += levelHtml('warn', `調整量が範囲（${LEARN.HOT_MIN}〜${LEARN.HOT_MAX}）の外です。スロットル周りの汚れや空気漏れ、ステップモーターの不調が考えられます。`);
  else h += levelHtml('ok', '暖機後のアイドリングを、普通の範囲の調整量で保てています。');

  h += `<p class="item">ステップモーター限界の目安（試験中）: ${d.stepperLimit ?? '--'}</p>`;
  if (d.stepperLimit == null) h += levelHtml('unknown', 'ECUがこの項目に答えていません。');
  else if (d.stepperLimit >= LEARN.STEPPER_MAX) h += levelHtml('warn', 'ECUがステップモーターの動く限界まで何度も調整しています。ステップモーターやスロットル周りの点検をおすすめします。');
  else h += levelHtml('ok', 'アイドル制御のステップモーターが、限界まで動かされた様子はありません。');
  h += noteHtml('基準: アイドルベース・Idle Hot・ステップモーター限界の目安は、MEMSFCRの判定基準。ステップモーター限界の目安は、数字が何を数えているのかまだ確かめていません（大きいと要注意、とされる値です）。');
  h += '</div>';

  // リセット前と今
  if (learnBefore) {
    const now = learnSnapshot(d);
    const row = (name, b, n, sg) => {
      const f = (v) => (sg ? fmtSigned(v) : (v ?? '--'));
      return `<p>${name}: ${f(b)} → ${f(n)}${b === n ? '（変化なし）' : ''}</p>`;
    };
    h += '<div class="learn-card"><h2>リセット前と今</h2>';
    h += row('長期燃料トリム', learnBefore.trim, now.trim, true);
    h += row('アイドルベース位置', learnBefore.base, now.base);
    h += row('Idle Hot', learnBefore.hot, now.hot);
    h += row('ステップモーター限界の目安', learnBefore.stepper, now.stepper);
    h += noteHtml('初期化の後は、暖機してしばらくアイドリング・走行すると、ECUが覚え直します。');
    h += '</div>';
  }

  body.innerHTML = h;
  updateResetCard(d);
}

function updateResetCard(d) {
  const demo = state === 'demo';
  const enabled = !!d && !learnRunning && (demo || (state === 'connected' && d.rpm === 0));
  const btn = $('btnLearnReset');
  btn.disabled = !enabled;
  btn.textContent = learnRunning ? '送信中…' : '学習値を初期化する…';
  $('learnEngineNote').hidden = demo || !d || d.rpm === 0;
  $('learnDemoNote').hidden = !demo;
  $('learnMsg').hidden = !learnMessage;
  $('learnMsg').textContent = learnMessage || '';
}

function openResetDialog() {
  const d = lastData;
  if (!d) return;
  const s = learnSnapshot(d);
  $('resetCurrent').textContent = `今の値（記録しておくと比べられます）: 長期燃料トリム ${fmtSigned(s.trim)} ／ アイドルベース ${s.base ?? '--'} ／ Idle Hot ${s.hot ?? '--'} ／ ステップモーター限界の目安 ${s.stepper ?? '--'}`;
  $('resetAgree').checked = false;
  $('resetConfirm').disabled = true;
  $('resetDialog').showModal();
}

async function runLearnReset() {
  $('resetDialog').close();
  const d = lastData;
  if (!d) return;
  const snap = learnSnapshot(d);
  const demo = state === 'demo';
  learnRunning = true;
  learnMessage = null;
  render();
  const ok = await queueCommand(CMD.RESET_ADAPTIVES, '学習値の初期化');
  learnRunning = false;
  if (ok) {
    learnBefore = snap;
    learnMessage = demo ? 'デモなので命令は送っていません（画面の流れの確認だけです）。'
      : '初期化の命令をECUが受け取りました。上の「リセット前と今」で値が変わったか確認してください。';
  } else {
    learnMessage = 'ECUから返事がありませんでした。初期化されていない可能性があります。';
  }
  render();
}

$('resetAgree').addEventListener('change', () => { $('resetConfirm').disabled = !$('resetAgree').checked; });
$('resetCancel').addEventListener('click', () => $('resetDialog').close());
$('resetConfirm').addEventListener('click', runLearnReset);
$('btnLearnReset').addEventListener('click', openResetDialog);

// =====================================================================
// ラボ版: 点火時期の補正（Android版ラボ IgnitionAdjustScreen.kt と同じ動き・文言・安全装置）
//  エンジン停止中だけ・1回1段・範囲の外へは押せない・押した後は少し待つ・最初に警告
// =====================================================================
const IGN_MIN = 116;
const IGN_MAX = 140;
const IGN_STD = 128;
const IGN_DEG_PER_STEP = 0.5;
const IGN_COOLDOWN_MS = 1500;
const IGN_RESET_STEP_MS = 400;
const IGN_RESET_MAX_STEPS = 30;
const ign = { value: null, running: false, agreed: false, outOfRange: false, message: null, before: null, history: [], pending: null };
function ignTime() { return new Date().toTimeString().slice(0, 8); }
function ignForget() { Object.assign(ign, { value: null, agreed: false, outOfRange: false, message: null, before: null, history: [], pending: null }); }
function ignCanSend(d) {
  return !!d && !ign.running && (state === 'demo' || (state === 'connected' && d.rpm === 0));
}
function renderIgnition(d) {
  $('ignWaiting').hidden = !!d;
  $('ignMain').hidden = !d;
  if (!d) return;
  const demo = state === 'demo';
  const v = ign.value;
  const can = ignCanSend(d);
  $('ignValue').textContent = v == null ? 'まだ分かりません' : `${v}（標準 ${IGN_STD}）`;
  $('ignValue').className = `big ${v == null ? '' : ign.outOfRange ? 'learn-bad' : v === IGN_STD ? 'learn-ok' : 'learn-warn'}`;
  const deg = v == null ? 0 : (IGN_STD - v) * IGN_DEG_PER_STEP;
  $('ignMeaning').textContent = v == null ? 'ECUは＋/−を押した時の返事で値を教えてくれます。押す前に読む方法は、まだ見つかっていません。'
    : deg === 0 ? '補正なし（標準）' : `標準より ${Math.abs(deg).toFixed(1)}° ${deg > 0 ? '進角' : '遅角'}（推定）`;
  $('ignNow').textContent = `エンジン: ${d.rpm === 0 ? '停止中' : `${d.rpm} rpm`} ／ 今の点火時期: ${d.ignition.toFixed(1)}° ／ データの補正欄(0x80の21番目): ${d.advanceOffset ?? '--'}`;
  $('ignEngineNote').hidden = demo || d.rpm === 0;
  $('btnIgnDown').disabled = !(can && !ign.outOfRange && (v == null || v > IGN_MIN));
  $('btnIgnUp').disabled = !(can && !ign.outOfRange && (v == null || v < IGN_MAX));
  $('btnIgnReset').disabled = !can;
  $('btnIgnDown').textContent = ign.running ? '送信中…' : '−1段（進角側）';
  $('btnIgnUp').textContent = ign.running ? '送信中…' : '＋1段（遅角側）';
  $('btnIgnReset').textContent = ign.running ? '送信中…' : `標準（${IGN_STD}）に戻す`;
  $('ignMsg').hidden = !ign.message;
  $('ignMsg').textContent = ign.message || '';
  $('ignRecord').hidden = !ign.before;
  if (ign.before) {
    $('ignBefore').textContent = `触る前（${ign.before.time}）: データの補正欄 ${ign.before.raw ?? '--'} ／ 点火時期 ${ign.before.deg.toFixed(1)}°`;
    $('ignHistory').innerHTML = ign.history.map((x) => `<p class="learn-note">${esc(x)}</p>`).join('');
  }
  $('ignDemoNote').hidden = !demo;
}
function ignStart(d) {
  if (!ign.before) ign.before = { time: ignTime(), raw: d.advanceOffset, deg: d.ignition };
  ign.running = true;
  ign.message = null;
  render();
}
async function ignFinish() {
  render();
  await sleep(IGN_COOLDOWN_MS);
  ign.running = false;
  render();
}
async function ignSend(cmd) {
  const d = lastData;
  if (!ignCanSend(d)) return;
  ignStart(d);
  const prev = ign.value;
  const step = cmd === CMD.IGN_UP ? 1 : -1;
  const label = step > 0 ? '＋1段' : '−1段';
  const reply = await queueAdjust(cmd, `点火補正 ${label}`);
  if (reply == null) {
    ign.message = 'ECUから返事がありませんでした。値は変わっていない可能性があります。';
    ign.history.unshift(`${ignTime()} ${label} → 返事なし`);
  } else {
    ign.value = reply;
    ign.outOfRange = reply < IGN_MIN || reply > IGN_MAX;
    if (ign.outOfRange) ign.message = `想定の範囲（${IGN_MIN}〜${IGN_MAX}）の外の値が返りました。これ以上動かさず、「標準に戻す」を押してください。`;
    else if (prev != null && reply !== prev + step) ign.message = `想定（${prev + step}）と違う値が返りました。動き方が資料と違う可能性があります。`;
    ign.history.unshift(`${ignTime()} ${label} → ${reply}`);
  }
  await ignFinish();
}
// 標準(128)に戻す: ＋/−を1段ずつ自動で送り、返事が128になったら止める。値が分からない時は、まず＋1段で値を知る
async function ignReset() {
  const d = lastData;
  if (!ignCanSend(d)) return;
  ignStart(d);
  let v = ign.value;
  let steps = 0;
  let problem = null;
  while (v !== IGN_STD) {
    if (steps >= IGN_RESET_MAX_STEPS) { problem = `${IGN_RESET_MAX_STEPS}段送っても標準に届きませんでした。`; break; }
    const reply = await queueAdjust(v == null || v < IGN_STD ? CMD.IGN_UP : CMD.IGN_DOWN, '点火補正 標準に戻す');
    steps++;
    if (reply == null) { problem = '途中でECUから返事が無くなりました。'; break; }
    if (reply < IGN_MIN || reply > IGN_MAX) { v = reply; problem = `想定の範囲（${IGN_MIN}〜${IGN_MAX}）の外の値（${reply}）が返りました。`; break; }
    if (reply === v) { problem = `値が動かなくなりました（${reply}）。`; break; }
    v = reply;
    if (v !== IGN_STD) await sleep(IGN_RESET_STEP_MS);
  }
  ign.value = v;
  ign.outOfRange = v != null && (v < IGN_MIN || v > IGN_MAX);
  ign.message = problem ? `${problem} キーを一度OFFにしてから、もう一度試してください。` : null;
  ign.history.unshift(`${ignTime()} 標準に戻す（${steps}段）→ ${v ?? '不明'}${problem ? '（途中で停止）' : ''}`);
  await ignFinish();
}
function ignRequest(action) {
  if (ign.agreed) { action(); return; }
  ign.pending = action;
  $('ignAgree').checked = false;
  $('ignConfirm').disabled = true;
  $('ignDialog').showModal();
}
$('btnIgnDown').addEventListener('click', () => ignRequest(() => ignSend(CMD.IGN_DOWN)));
$('btnIgnUp').addEventListener('click', () => ignRequest(() => ignSend(CMD.IGN_UP)));
$('btnIgnReset').addEventListener('click', () => ignRequest(ignReset));
$('ignAgree').addEventListener('change', () => { $('ignConfirm').disabled = !$('ignAgree').checked; });
$('ignCancel').addEventListener('click', () => { ign.pending = null; $('ignDialog').close(); });
$('ignConfirm').addEventListener('click', () => {
  $('ignDialog').close();
  ign.agreed = true;
  const action = ign.pending;
  ign.pending = null;
  if (action) action();
});

// =====================================================================
// ラボ版: デジタル画面(HUD)（Android版ラボ HudScreen.kt と同じ配置・同じ色）
//  スマホをダッシュボードに置き、フロントガラスに映して使う。背景は黒、文字だけが浮いて見える。
//  車速はスマホのGPS（デモはデモの車速）、それ以外はECUの値。仮想の 660×400 の座標で描く。
//  入る: アナログ画面の上下スワイプ / 出る: 上下スワイプ・長押し（アナログへ）、←（シンプルへ）
// =====================================================================
const HUD_W = 660;
const HUD_H = 400;
const HUD_LONG_PRESS_MS = 600;
const HUD_CONTROLS_MS = 5000;
const HUD_FAULT_TEXT = {
  coolant: { ja: '水温センサーエラー', en: 'Coolant Sensor Error' },
  intake: { ja: '吸気温センサーエラー', en: 'Intake Temp Sensor Error' },
  fuelPump: { ja: '燃料ポンプ回路エラー', en: 'Fuel Pump Circuit Error' },
  throttle: { ja: 'スロットル回路エラー', en: 'Throttle Pot Circuit Error' },
};
const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

function enterHud() { hudOn = true; showScreen('live', false); }
function exitHud() { hudOn = false; showScreen('live', false); }
let hudCtrlTimer = null;
function wakeHudControls() {
  $('hudCtrl').classList.remove('hide');
  clearTimeout(hudCtrlTimer);
  hudCtrlTimer = setTimeout(() => $('hudCtrl').classList.add('hide'), HUD_CONTROLS_MS);
}
function wireHud() {
  let start = null;
  let longTimer = null;
  const view = $('viewHud');
  view.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    start = { x: e.clientX, y: e.clientY };
    clearTimeout(longTimer);
    longTimer = setTimeout(() => { start = null; exitHud(); }, HUD_LONG_PRESS_MS);
  });
  view.addEventListener('pointermove', (e) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) clearTimeout(longTimer);
  });
  view.addEventListener('pointerup', (e) => {
    clearTimeout(longTimer);
    if (!start) return;
    const dy = e.clientY - start.y;
    const moved = Math.hypot(e.clientX - start.x, dy);
    start = null;
    if (Math.abs(dy) >= SWIPE_THRESHOLD_PX) exitHud();
    else if (moved < 10) wakeHudControls(); // タップで操作ボタンを出す
  });
  view.addEventListener('pointercancel', () => { clearTimeout(longTimer); start = null; });
  $('btnHudBack').addEventListener('click', () => setMode('simple'));
  $('btnHudMirror').addEventListener('click', () => {
    hudMirror = !hudMirror;
    store('hudMirror', hudMirror ? '1' : '0');
    $('viewHud').classList.toggle('mirror', hudMirror);
    $('btnHudMirror').classList.toggle('active', hudMirror);
    wakeHudControls();
  });
}

function hudText(ctx, text, x, y, size, color, align = 'left', bold = false) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px -apple-system, "Helvetica Neue", sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}
function hexPath(ctx, x, y, l, t, vertical) {
  const pts = vertical
    ? [[x + t / 2, y], [x + t, y + t / 2], [x + t, y + l - t / 2], [x + t / 2, y + l], [x, y + l - t / 2], [x, y + t / 2]]
    : [[x, y + t / 2], [x + t / 2, y], [x + l - t / 2, y], [x + l, y + t / 2], [x + l - t / 2, y + t], [x + t / 2, y + t]];
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}
function sevenSeg(ctx, x, y, w, h, ch, on, off) {
  const t = w * 0.24;
  const g = 1.8;
  const sl = h / 2 - t / 2 - 2 * g;
  const hl = w - t - 2 * g;
  const lit = SEGMENTS[ch] || '';
  const seg = (name, sx, sy, len, vertical) => {
    hexPath(ctx, sx, sy, len, t, vertical);
    ctx.fillStyle = lit.includes(name) ? on : off;
    ctx.fill();
  };
  seg('a', x + t / 2 + g, y, hl, false);
  seg('g', x + t / 2 + g, y + h / 2 - t / 2, hl, false);
  seg('d', x + t / 2 + g, y + h - t, hl, false);
  seg('f', x, y + t / 2 + g, sl, true);
  seg('b', x + w - t, y + t / 2 + g, sl, true);
  seg('e', x, y + h / 2 + g, sl, true);
  seg('c', x + w - t, y + h / 2 + g, sl, true);
}
// str は数字・空白・小数点。桁数は3（小数点は数えない）に空白でそろえる。空白は消灯の桁
function sevenSegNumber(ctx, x, y, w, h, str, on, off, gap) {
  for (let i = 0; i < 3; i++) sevenSeg(ctx, x + i * (w + gap), y, w, h, '8', '#000', off);
  const digits = [...str].filter((c) => c !== '.').length;
  const padded = ' '.repeat(Math.max(0, 3 - digits)) + str;
  let cx = x;
  for (const c of padded) {
    if (c === '.') {
      const d = w * 0.24;
      ctx.fillStyle = on;
      ctx.fillRect(cx - gap + 3, y + h - d, d, d);
      cx += d + 5;
    } else {
      sevenSeg(ctx, cx, y, w, h, c, on, off);
      cx += w + gap;
    }
  }
}

function drawHud(d) {
  const canvas = $('hudCanvas');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const s = Math.min(w / HUD_W, h / HUD_H);
  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (w - HUD_W * s) / 2, dpr * (h - HUD_H * s) / 2);

  const speedRaw = currentSpeed();
  const speed = speedRaw == null ? null : Math.round(speedRaw);
  const active = FAULTS.filter((f) => d.faults[f.key]);
  const warning = active.length === 0 ? null
    : active.length === 1 ? tx(HUD_FAULT_TEXT[active[0].key]) : t('hudFaultMulti', active.length);
  const gpsNote = state === 'demo' ? null
    : (!navigator.geolocation || gpsDenied) ? t('hudGpsOff')
      : speed == null ? t('hudGpsSearching') : null;

  // タコメーター一式を左に寄せ、上部中央の時計と「6」のあたりが重ならないようにする（11-22）
  const cx = 200;
  const cy = 190;
  const white = '#fff';
  const rad = (deg) => (deg * Math.PI) / 180;
  // 回転数: 現在値の青い弧（6000rpm以上は赤）
  const rpm = Math.min(7000, Math.max(0, d.rpm));
  const sweep = 225 * (rpm / 7000);
  if (sweep > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, 105, rad(90), rad(90 + sweep));
    ctx.strokeStyle = d.rpm >= 6000 ? '#FF3B30' : '#2F5BFF';
    ctx.lineWidth = 12;
    ctx.lineCap = 'butt';
    ctx.stroke();
  }
  // 目盛り（28本）と数字 0〜7（x1000rpm）
  for (let i = 0; i < 28; i++) {
    const th = 90 + (225 * (i + 0.5)) / 28;
    const px = cx + 126 * Math.cos(rad(th));
    const py = cy + 126 * Math.sin(rad(th));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rad(th));
    ctx.fillStyle = '#8C8C8C';
    ctx.fillRect(-7, -2.5, 14, 5);
    ctx.restore();
  }
  for (let k = 0; k <= 7; k++) {
    const th = rad(90 + (225 * k) / 7);
    hudText(ctx, String(k), cx + 155 * Math.cos(th), cy + 155 * Math.sin(th) + 7, 22, white, 'center');
  }
  // センサー故障ランプ（アナログ画面と同じ4つ。正常=緑、故障=赤）
  FAULTS.forEach((f, j) => {
    const x = cx - 51 + j * 34;
    ctx.beginPath();
    ctx.arc(x, 128, 13, 0, Math.PI * 2);
    ctx.fillStyle = d.faults[f.key] ? '#E53935' : '#43A047';
    ctx.fill();
    hudText(ctx, f.icon, x, 133, 13, white, 'center');
  });
  // 車速（GPS）。1〜2桁の時は左の桁が消灯。単位は見えている数字に合わせて右詰め
  const sx = cx - 88;
  sevenSegNumber(ctx, sx, 150, 52, 96, speed == null ? '' : String(Math.min(999, Math.max(0, speed))), white, '#161616', 10);
  hudText(ctx, 'km/h', sx + 176, 270, 17, white, 'right');
  if (gpsNote) hudText(ctx, gpsNote, 12, 392, 15, '#FFC107');
  hudText(ctx, 'x1000/min', cx + 22, 326, 15, white);
  ctx.fillStyle = '#2FC15A';
  ctx.fillRect(cx + 22, 334, 128, 6);
  // MAP（オレンジ）
  sevenSegNumber(ctx, 432, 26, 30, 56, String(Math.min(999, Math.max(0, d.map))), '#FF9A1E', '#1A1208', 6);
  hudText(ctx, 'MAP', 553, 52, 16, white);
  hudText(ctx, 'kPa', 553, 74, 14, '#FF9A1E');
  // 電圧（緑）
  sevenSegNumber(ctx, 432, 106, 30, 56, Math.min(99.9, Math.max(0, d.battery)).toFixed(1), '#37E06D', '#0B1A0F', 6);
  hudText(ctx, 'BATT', 553, 132, 16, white);
  hudText(ctx, 'V', 553, 154, 14, '#37E06D');
  // 警告の文字（センサー異常）
  ctx.beginPath();
  ctx.roundRect(432, 178, 196, 30, 5);
  if (warning) {
    ctx.fillStyle = '#C62828';
    ctx.fill();
    hudText(ctx, warning, 530, 199, 15, white, 'center', true);
  } else {
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    hudText(ctx, t('hudNoErrors'), 530, 199, 15, '#555', 'center');
  }
  // 水温バー（120/80/40）と水温
  [['120', '#FF7A1A', 110], ['80', '#37E06D', 80], ['40', '#3AA0FF', 40]].forEach(([label, color, min], i) => {
    const y = 232 + i * 30;
    hudText(ctx, label, 476, y + 10, 20, white, 'right');
    ctx.fillStyle = d.coolant >= min ? color : '#1D1D1D';
    ctx.fillRect(490, y, 130, 10);
  });
  hudText(ctx, t('hudWater'), 476, 372, 15, white, 'right');
  sevenSegNumber(ctx, 490, 336, 28, 52, String(Math.min(999, Math.max(0, d.coolant))), white, '#161616', 6);
  hudText(ctx, '°C', 592, 388, 24, white, 'left', true);
}

// =====================================================================
// ラボ版: 接続画面の「ラボ版の設定」（Android版ラボ LabSettingsSlot.kt と同じ項目）
// =====================================================================
function wireLabSettings() {
  const startScreen = store('startScreen') || 'last';
  const checks = { startScreen, movement, drive: driveProfile };
  for (const [name, value] of Object.entries(checks)) {
    for (const r of document.querySelectorAll(`input[name="${name}"]`)) {
      r.checked = r.value === value;
      r.addEventListener('change', () => {
        if (!r.checked) return;
        if (name === 'startScreen') store('startScreen', r.value);
        if (name === 'movement') setMovement(r.value);
        if (name === 'drive') { driveProfile = r.value; store('drive', r.value); }
      });
    }
  }
  $('optRecordPos').checked = recordPosition;
  $('optRecordPos').addEventListener('change', (e) => onRecordPositionChange(e.target.checked));
  $('gpsRetry').addEventListener('click', () => { $('gpsDialog').close(); retryGps('GPSを手動でやり直し'); });
  $('gpsClose').addEventListener('click', () => $('gpsDialog').close());
  $('posYes').addEventListener('click', () => { $('posDialog').close(); onRecordPositionChange(true); });
  $('posNo').addEventListener('click', () => { $('posDialog').close(); setRecordPosition(false); askLocationPermission(); });
  if (store('recordPosition') == null) $('posDialog').showModal(); // 答えた後に許可を求める
  else setTimeout(askLocationOnOpen, 500);
  $('optDev').checked = devEnabled;
  $('optDev').addEventListener('change', (e) => setDevEnabled(e.target.checked));
}

// =====================================================================
// ラボ版: 開発者モード（Android版ラボ DeveloperMonitor / ChangeDetector / DeveloperScreen と同じ）
//  オンの間だけ、故障バイトやセンサー値の変化を見つけてバナーと音で知らせ、履歴を溜める。
//  iPhoneのブラウザは振動できないので、音だけ鳴らす。
// =====================================================================
const DEV_MAX_EVENTS = 20;
const DEV_MAX_TESTS = 10;
const DEV_RECENT_MS = 15000;
const DEV_BANNER_MS = 10000;
const ALWAYS_FF_DTC = [3, 4]; // 10-06以降の全走行ログで常に0xFFだった（接続直後の知らせからは外す）
const COOLANT_FALLBACK_C = 60; // 予備値（ヘインズ p89）
const INTAKE_FALLBACK_C = 35;
const FALLBACK_JUMP_C = 8;
const TPS_LOW_V = 0.1;
const TPS_HIGH_V = 4.9;
const TPS_JUMP_V = 0.3;
let devEnabled = store('devMode') === '1';
const dev = { events: [], baseline: null, lastChange: [0, 0, 0, 0, 0], tests: [], prev: null, prevBytes: null, bannerTimer: null };
let devAudio = null;

function dtcBytes(d) { return [d.dtc0, d.dtc1, d.dtc2, d.dtc3, d.dtc4].map((v) => v ?? 0); }
function bits8(v) { const b = (v & 0xff).toString(2).padStart(8, '0'); return `${b.slice(0, 4)} ${b.slice(4)}`; }
function clockSec(ms) { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; }

function setDevEnabled(on) {
  devEnabled = on;
  store('devMode', on ? '1' : '0');
  if (on) unlockDevAudio();
  else hideDevBanner();
  $('optDev').checked = on;
  updateDevOverlay();
  log(`開発者モード ${on ? 'ON' : 'OFF'}`);
}
function devResetSession() { dev.prev = null; dev.prevBytes = null; }
function updateDevOverlay() { $('devBtn').hidden = !devEnabled; }

// 前回と比べて「実車のセンサー故障テストで見たい変化」を文章にする（ChangeDetector.kt と同じ）
function devDetect(cur) {
  const p = dev.prev;
  dev.prev = cur;
  const out = [];
  const curBytes = dtcBytes(cur);
  if (!p) {
    curBytes.forEach((v, i) => { if (v !== 0 && !ALWAYS_FF_DTC.includes(i)) out.push(`接続直後からdtc${i}=${bits8(v)}`); });
    return out;
  }
  const prevBytes = dtcBytes(p);
  curBytes.forEach((v, i) => {
    const before = prevBytes[i];
    if (v === before) return;
    const diff = v ^ before;
    const bits = [7, 6, 5, 4, 3, 2, 1, 0].filter((b) => diff & (1 << b)).map((b) => `bit${b}${v & (1 << b) ? 'ON' : 'OFF'}`).join(' ');
    out.push(`dtc${i} ${bits8(before)}→${bits8(v)} (${bits})`);
  });
  if (cur.coolant === COOLANT_FALLBACK_C && Math.abs(cur.coolant - p.coolant) >= FALLBACK_JUMP_C) {
    out.push(`水温が予備値(${COOLANT_FALLBACK_C}℃)に急変 (${p.coolant}→${cur.coolant})`);
  }
  if (cur.intake === INTAKE_FALLBACK_C && Math.abs(cur.intake - p.intake) >= FALLBACK_JUMP_C) {
    out.push(`吸気温が予備値(${INTAKE_FALLBACK_C}℃)に急変 (${p.intake}→${cur.intake})`);
  }
  if (cur.crankshaftPos != null && cur.crankshaftPos !== p.crankshaftPos) {
    out.push(`クランク(0x19) ${p.crankshaftPos}→${cur.crankshaftPos} (回転数${cur.rpm})`);
  }
  const v = cur.tpsV;
  const pv = p.tpsV;
  if (v <= TPS_LOW_V && pv >= TPS_LOW_V + TPS_JUMP_V) out.push(`TPS電圧が0V付近に急変 (${pv.toFixed(2)}→${v.toFixed(2)}V)`);
  if (v >= TPS_HIGH_V && pv <= TPS_HIGH_V - TPS_JUMP_V) out.push(`TPS電圧が5V付近に急変 (${pv.toFixed(2)}→${v.toFixed(2)}V)`);
  return out;
}

function devOnData(d) {
  if (!devEnabled) return;
  if (!dev.baseline) dev.baseline = d;
  const bytes = dtcBytes(d);
  if (dev.prevBytes) {
    const now = Date.now();
    bytes.forEach((v, i) => { if (v !== dev.prevBytes[i]) dev.lastChange[i] = now; });
  }
  dev.prevBytes = bytes;
  const texts = devDetect(d);
  if (!texts.length) return;
  const now = Date.now();
  const events = texts.map((text) => ({ time: now, text }));
  events.forEach((e) => log(`[dev] ${e.text}`));
  dev.events = [...events.reverse(), ...dev.events].slice(0, DEV_MAX_EVENTS);
  showDevBanner(events[0]);
  devBeep();
}
function showDevBanner(e) {
  const b = $('devBanner');
  b.textContent = `変化 ${clockSec(e.time)}  ${e.text}`;
  b.hidden = false;
  clearTimeout(dev.bannerTimer);
  dev.bannerTimer = setTimeout(hideDevBanner, DEV_BANNER_MS);
}
function hideDevBanner() { $('devBanner').hidden = true; clearTimeout(dev.bannerTimer); }
// iPhoneは、画面を触った時に音の準備をしておかないと鳴らせない
function unlockDevAudio() {
  try {
    if (!devAudio) devAudio = new (window.AudioContext || window.webkitAudioContext)();
    if (devAudio.state === 'suspended') devAudio.resume();
  } catch (e) { /* 音が使えない端末は鳴らさない */ }
}
function devBeep() {
  if (!devAudio) return;
  try {
    const osc = devAudio.createOscillator();
    const gain = devAudio.createGain();
    osc.frequency.value = 1200;
    gain.gain.value = 0.25;
    osc.connect(gain).connect(devAudio.destination);
    osc.start();
    osc.stop(devAudio.currentTime + 0.25);
  } catch (e) { /* 無視 */ }
}
function devAddTest(record) {
  log(`[dev] actuator test ${record.name} success=${record.success} before=${record.before?.map(bits8).join(',')} after=${record.after?.map(bits8).join(',')}`);
  dev.tests = [record, ...dev.tests].slice(0, DEV_MAX_TESTS);
  renderDevTests();
}

// 8ビットの表示。基準と違うビットは赤、直近に変わったバイトは橙
function bitsHtml(value, reference, recent) {
  const bits = bits8(value);
  const ref = reference == null ? null : bits8(reference);
  return [...bits].map((c, i) => {
    if (c === ' ') return ' ';
    if (ref && ref[i] !== c) return `<b>${c}</b>`;
    return recent ? `<i>${c}</i>` : c;
  }).join('');
}
function renderDeveloper() {
  const d = lastData;
  const now = Date.now();
  $('devConn').textContent = `接続: ${state}　／　赤=基準から変わったビット、橙=直近15秒に変わったバイト`;
  $('btnDevBaseline').disabled = !d;
  // 故障バイト
  let html = '<h3>故障バイト（0x80: dtc0・dtc1 / 0x7D: dtc2〜dtc4）</h3>';
  if (!d) {
    html += '<p class="note">データ待ち</p>';
  } else {
    const base = dev.baseline ? dtcBytes(dev.baseline) : null;
    dtcBytes(d).forEach((v, i) => {
      const tch = dev.lastChange[i];
      const recent = tch !== 0 && now - tch < DEV_RECENT_MS;
      html += `<div><span class="mono">dtc${i} </span><span class="mono bits">${bitsHtml(v, base?.[i], recent)}</span>`
        + `<span class="when">${tch ? `最終変化 ${clockSec(tch)}` : ''}</span></div>`;
    });
    html += `<p class="note">${base ? `基準: ${base.map((b) => bits8(b).replace(' ', '')).join(' ')}` : '基準: まだ無し'}</p>`;
  }
  $('devBytes').innerHTML = html;
  // 基準との差（センサー値）
  const b = dev.baseline;
  let diff = '<h3>基準との差（センサー値）</h3>';
  if (!d || !b) {
    diff += '<p class="note">基準かデータがまだありません</p>';
  } else {
    const f = (x, n) => (x == null ? '--' : Number(x).toFixed(n));
    const row = (name, cur, base, changed, note = '') =>
      `<tr><td>${esc(name)}</td><td class="base">${esc(base)}</td><td class="${changed ? 'changed' : ''}">${esc(cur)}</td><td class="note">${esc(note)}</td></tr>`;
    diff += '<table><tr><td>項目</td><td>基準</td><td>今</td><td></td></tr>'
      + row('吸気温℃', d.intake, b.intake, d.intake !== b.intake, d.intake === INTAKE_FALLBACK_C ? '予備値と同じ' : '')
      + row('水温℃', d.coolant, b.coolant, d.coolant !== b.coolant, d.coolant === COOLANT_FALLBACK_C ? '予備値と同じ' : '')
      + row('MAP kPa', d.map, b.map, d.map !== b.map)
      + row('TPS電圧V', f(d.tpsV, 2), f(b.tpsV, 2), Math.abs(d.tpsV - b.tpsV) >= 0.1,
        d.tpsV <= TPS_LOW_V ? '0V付近' : d.tpsV >= TPS_HIGH_V ? '5V付近' : '')
      + row('スロットル角°', f(d.throttleAngle, 1), f(b.throttleAngle, 1), Math.abs((d.throttleAngle ?? 0) - (b.throttleAngle ?? 0)) >= 1)
      + row('回転数', d.rpm, b.rpm, d.rpm !== b.rpm)
      + row('クランク(0x19)', d.crankshaftPos ?? '--', b.crankshaftPos ?? '--', d.crankshaftPos !== b.crankshaftPos,
        d.crankshaftPos === 0 ? '0(MEMSFCRは故障扱い)' : '')
      + row('進角ｵﾌｾｯﾄ(0x15)', d.advanceOffset ?? '--', b.advanceOffset ?? '--', d.advanceOffset !== b.advanceOffset)
      + row('点火進角°', f(d.ignition, 1), f(b.ignition, 1), Math.abs(d.ignition - b.ignition) >= 2)
      + row('電圧V', f(d.battery, 1), f(b.battery, 1), Math.abs(d.battery - b.battery) >= 0.5)
      + row('IAC位置', d.iac, b.iac, d.iac !== b.iac)
      + row('パージ%', d.canister ?? '--', b.canister ?? '--', d.canister !== b.canister)
      + row('ラムダmV', d.lambdaMv ?? '--', b.lambdaMv ?? '--', Math.abs((d.lambdaMv ?? 0) - (b.lambdaMv ?? 0)) >= 100)
      + '</table>';
  }
  $('devDiff').innerHTML = diff;
  // 変化の履歴
  $('devEvents').innerHTML = dev.events.length
    ? dev.events.map((e) => `<div class="dev-event"><span class="mono">${clockSec(e.time)}</span>  ${esc(e.text)}</div>`).join('')
    : '<p class="note">まだ変化はありません</p>';
}
// 部品テストの前後（部品テスト画面の下に、開発者モードの時だけ出す）
function renderDevTests() {
  const box = $('devTests');
  box.hidden = !devEnabled;
  if (!devEnabled) return;
  let html = '<h3>開発者: 部品テストの前後の故障バイト</h3>';
  if (!dev.tests.length) html += '<p class="note">テストを押すと、押す前と2秒後を並べて出します</p>';
  for (const r of dev.tests) {
    html += `<p>${clockSec(r.time)} ${esc(r.name)} ${r.success ? '' : '(失敗)'}</p>`;
    for (let i = 0; i < 5; i++) {
      const b = r.before?.[i];
      const a = r.after?.[i];
      html += `<div class="mono bits" style="font-size:14px">dtc${i} ${b != null ? bitsHtml(b, null) : '--------'} → ${a != null ? bitsHtml(a, b) : '--------'}</div>`;
    }
  }
  box.innerHTML = html;
}
function wireDeveloper() {
  $('devBtn').addEventListener('click', () => { unlockDevAudio(); if (screen !== 'developer') showScreen('developer'); });
  $('devBanner').addEventListener('click', () => { hideDevBanner(); if (screen !== 'developer') showScreen('developer'); });
  $('btnDevBaseline').addEventListener('click', () => { dev.baseline = lastData; log(`[dev] baseline recorded: dtc=${lastData ? dtcBytes(lastData).map(bits8).join(',') : ''}`); render(); });
  $('btnDevClear').addEventListener('click', () => {
    dev.events = []; dev.tests = []; dev.lastChange = [0, 0, 0, 0, 0];
    hideDevBanner();
    render();
  });
  $('btnDevOff').addEventListener('click', () => { setDevEnabled(false); goBack(); });
  document.addEventListener('pointerdown', () => { if (devEnabled) unlockDevAudio(); }, { once: true });
  setInterval(() => { if (screen === 'developer') renderDeveloper(); }, 1000);
  updateDevOverlay();
}

// =====================================================================
// ラボ版: ログ一覧の「解析する」（Android版ラボ LogListScreen.kt と同じ形式）
//  ログを圧縮して URL の # の後ろに入れ、ログ解析ページを開く:
//  #log=<raw deflate を base64url(=なし)>&name=<ファイル名>
//  Bluefyは新しいタブを開くとホーム(Google)が出て解析ページへ移れないので、
//  タブは使わず、この画面の上に重ねて出す（車との接続も切れない）
// =====================================================================
const ANALYZER_URL = 'https://rovermems.github.io/RoverMEMS/lab/'; // 地図付きのラボ版ページ
// これより長いと開けないブラウザがあるので、解析ページだけ開いて「読み込む」で選んでもらう
const MAX_HASH_CHARS = 1500000;
async function openInAnalyzer(meta) {
  let url = ANALYZER_URL;
  let message = null;
  try {
    if (logger.cur && logger.cur.id === meta.id) await flushLog();
    const text = await readLogText(meta.id);
    if (typeof CompressionStream === 'undefined') throw new Error('CompressionStream なし');
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    const encoded = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (encoded.length > MAX_HASH_CHARS) message = t('analyzeTooBig');
    else url = `${ANALYZER_URL}#log=${encoded}&name=${encodeURIComponent(meta.name)}`;
  } catch (e) {
    log(`解析ページへ渡せなかった: ${e.message}`);
    message = t('analyzeNoSupport');
  }
  closeAnalyzer();
  const frame = document.createElement('iframe');
  frame.title = t('analyze');
  frame.src = url;
  $('analyzerView').append(frame);
  $('analyzerView').hidden = false;
  document.body.style.overflow = 'hidden'; // 後ろの画面が一緒に動かないように
  if (message) alert(message);
}
function closeAnalyzer() {
  const frame = $('analyzerView').querySelector('iframe');
  if (frame) frame.remove();
  $('analyzerView').hidden = true;
  document.body.style.overflow = '';
}
$('analyzerClose').addEventListener('click', closeAnalyzer);

// ラボ版の追加分（下の方で const/let を宣言している）を読み込んでから始める
init();
