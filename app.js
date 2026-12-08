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
const APP_VERSION = '0.9.4-lab';
// ラボ版: 0xFB（ステップモーター位置）をこの回数に1回読む。答えないECUは3回続けて失敗したらその接続中は読まない
const IAC_FB_EVERY = 20;
const GIVE_UP_IAC_FB_AFTER = 3;
const ECHO_TIMEOUT_MS = 1500;
const FRAME_TIMEOUT_MS = 3000;
const GATT_CONNECT_TIMEOUT_MS = 8000;
const CONNECT_ATTEMPTS = 3;
const CONNECT_RETRY_DELAY_MS = 1000;
// セル中にATOM LiteのACC電源が落ちて切れる → 最長60秒、1.5秒おきにつなぎ直す
const AUTO_RECONNECT_WINDOW_MS = 60000;
const AUTO_RECONNECT_INTERVAL_MS = 1500;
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
  + 'stepperLimit,iacPositionFb';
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
    logList: 'ログ一覧',
    clearFaults: 'エラークリア',
    clearOk: 'エラーコードをクリアしました',
    clearNg: 'クリアに失敗しました',
    recording: '記録中: {0}',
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
    logList: 'Log List',
    clearFaults: 'Clear Errors',
    clearOk: 'Fault codes cleared',
    clearNg: 'Clear failed',
    recording: 'Recording: {0}',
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
};
const DIAL_ORDER = ['rpm', 'coolant', 'battery', 'map'];
// 文字盤の画像。ブラックは同じ名前に _black を付けたもの（Android版 skinnedFaceRes と同じ）
function faceSrc(key) { return `img/${key}${faceSkin === 'black' ? '_black' : ''}.webp`; }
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
  idleSwitch: { ja: 'アクセルから完全に足を離している(スロットル全閉)時にONになるスイッチです。', en: 'ON when your foot is fully off the accelerator (throttle closed).' },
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
function log(msg) {
  const line = `${((performance.now() - t0) / 1000).toFixed(3).padStart(8, ' ')}  ${msg}`;
  logLines.push(line);
  if (logLines.length > 3000) logLines.splice(0, 1000);
  const el = $('log');
  if ($('diag').open) {
    el.textContent += line + '\n';
    if (el.textContent.length > 80000) el.textContent = logLines.slice(-500).join('\n') + '\n';
    el.scrollTop = el.scrollHeight;
  }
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
    // 0x80の故障バイトそのまま。画面に出しているのは下の4ビットだけ（残りは実車テストでどれが動くか確かめる用）
    dtc0: f80[13],
    dtc1: f80[14],
    faults: {
      coolant: (f80[13] & 0x01) !== 0,
      intake: (f80[13] & 0x02) !== 0,
      fuelPump: (f80[14] & 0x02) !== 0,
      throttle: (f80[14] & 0x80) !== 0,
    },
    // アイドルスイッチは offset 18 の bit4（MemsData.kt のコメント参照）
    idleSwitch: (f80[18] & 0x10) !== 0,
    iac: f80[18],
    // MEMSFCRの解析で使う生の値（ログ解析ツール用）
    idleHot: f80[16],
    idleDeviation: (f80[19] << 8) | f80[20],
    ignition: f80[22] * 0.5 - 24,
    coilMs: ((f80[23] << 8) | f80[24]) * 0.002,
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
      const { cmd, label, resolve } = commandQueue.shift();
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
    if (!skipIacFb && cycle % IAC_FB_EVERY === 1) {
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
    if (!(await reconnectLoop(my))) {
      if (my === session) failConnection(['connectionLost']);
      return;
    }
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

function startDemo() {
  stopAll();
  const my = ++session;
  demoRevAt = null;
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
      idleSwitch: rev === 0, iac: 45, idleDeviation: Math.round(wobble), ignition: 12 + rev * 18,
      coilMs: 3.2, throttleAngle: rev * 40, afr: 14.7, lambdaMv: Math.round(450 + Math.sin(sec * 5) * 380),
      lambdaFreq: 12, lambdaDuty: 50, lambdaStatus: true, closedLoop: rev === 0, ltft: 2, stft: 0,
      canister: 0, idleBase: 30, idleError: 0, ambient: 200, fuelTemp: 200, dtc0: 0, dtc1: 0, dtc2: 0, dtc3: 0, dtc4: 0, idleHot: 30, idleSpeedOffset: 0,
      stepperLimit: 0, iacFb: null,
    };
    if (sec < 0) {
      // キーON（エンジン停止）とセルを回している間
      const cranking = sinceOn >= DEMO_ENGINE_START_S;
      Object.assign(d, {
        rpm: cranking ? 220 + Math.round(Math.random() * 30 - 15) : 0,
        battery: cranking ? 10.8 : 12.4, map: 98, tpsV: 0.56, coolant: 62, ignition: 0,
        idleSwitch: true, closedLoop: false, lambdaMv: 450, throttleAngle: 0,
      });
    } else {
      const revT = demoRevAt == null ? null : (now - demoRevAt) / 1000;
      if (revT != null && revT <= REV_UP_S + REV_HOLD_S + REV_DOWN_S) {
        const [load, rpm] = revProfile(revT, 860);
        Object.assign(d, {
          rpm: Math.round(rpm), map: Math.round(30 + load * 60), tpsV: 0.56 + load * 3.4,
          throttleAngle: load * 80, idleSwitch: load < 0.1, closedLoop: false,
        });
      }
    }
    onData(d, false);
  }, 250);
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
    d.stepperLimit ?? '', d.iacFb ?? '',
  ].join(','));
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
}
setInterval(() => {
  if (!logger.cur) return;
  flushLog();
  // 接続が30秒途切れたら記録を終える。セル中の一瞬の切断は同じファイルに続く
  if (Date.now() - logger.lastSampleAt > LOG_AUTO_STOP_AFTER_MS) stopLogging();
}, LOG_FLUSH_INTERVAL_MS);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushLog();
  else if (['connected', 'connecting', 'reconnecting', 'demo'].includes(state)) acquireWakeLock();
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
// アナログの「スタイル」: 文字盤(cream/black)とタコメーターの針(smooth/chrono)。端末に保存
let faceSkin = store('faceSkin') === 'black' ? 'black' : 'cream';
let movement = store('movement') === 'chrono' ? 'chrono' : 'smooth';
let backStack = [];
let lastData = null;
let history = [];
let slots = (store('analogSlots') || 'rpm,coolant').split(',');
if (slots.length !== 2 || !slots.every((s) => DIALS[s])) slots = ['rpm', 'coolant'];

function isLive() { return ['connecting', 'connected', 'reconnecting', 'demo'].includes(state); }

function onData(d, record) {
  lastData = d;
  requestOpeningOnce();
  history.push(d);
  if (history.length > MAX_HISTORY_SIZE) history.shift();
  if (record) logSample(d);
  render();
}

function setState(next, message) {
  const wasLive = isLive();
  state = next;
  stateMessage = message || null;
  const live = isLive();
  if (live && !wasLive) {
    mode = savedMode();
    resetOpening();
    history = [];
    lastData = null;
    showScreen('live', false);
  }
  if (!live) {
    lastData = null;
    history = [];
    if (screen === 'live' || screen === 'actuator' || screen === 'learning') { backStack = []; showScreen('connect', false); }
  }
  updateStateTexts();
  updateBar();
  render();
}
function updateStateTexts() {
  $('connectMsg').hidden = !stateMessage;
  $('connectMsg').textContent = stateMessage ? t(...stateMessage) : '';
  $('btnReconnect').hidden = !(state === 'error' && device);
  $('btnConnect').textContent = state === 'error' && device ? t('chooseOther') : t('connectBt');
  $('btnStop').textContent = state === 'demo' ? t('exitDemo') : t('disconnect');
  $('versionNote').textContent = t('version', APP_VERSION);
}

function showScreen(name, pushBack = true) {
  if (pushBack && screen !== name) backStack.push(screen);
  screen = name;
  const sections = {
    connect: 'viewConnect', live: 'viewLive', actuator: 'viewActuator', logs: 'viewLogs', logchart: 'viewLogChart',
    learning: 'viewLearning',
  };
  const analog = name === 'live' && mode === 'analog';
  for (const [key, id] of Object.entries(sections)) $(id).hidden = key !== name || analog;
  $('viewAnalog').hidden = !analog;
  document.body.classList.toggle('mode-analog', analog);
  if (analog) wakeControls();
  else $('styleMenu').hidden = true;
  $('menu').hidden = true;
  if (name === 'logs') refreshLogList();
  updateBar();
  render();
  window.scrollTo(0, 0);
}
function goBack() {
  let prev = backStack.pop() || 'connect';
  if ((prev === 'live' || prev === 'actuator' || prev === 'learning') && !isLive()) prev = 'connect';
  showScreen(prev, false);
}
function setMode(next) {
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
      connect: t('appTitle'), actuator: t('actuatorTitle'), logs: t('logsTitle'), logchart: logChart.name,
      learning: 'ECUの学習状態',
    }[screen];
  }
  $('btnMenu').hidden = screen !== 'live';
  for (const b of $('menu').querySelectorAll('[data-mode]')) b.classList.toggle('active', b.dataset.mode === mode);
  const reconnecting = state === 'reconnecting' || state === 'error';
  $('btnAnalogReconnect').hidden = !reconnecting;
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
    el.classList.toggle('with-spy', usesChrono(key));
    const box = el.querySelector('.digital');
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
function usesChrono(key) { return key === 'rpm' && movement === 'chrono'; }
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
  item(t('needleChrono'), movement === 'chrono', () => setMovement('chrono'));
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
  store('analogSlots', slots.join(','));
  setupDials();
  render();
}
// 背景スワイプ: 今表示されていない2つのメーターに丸ごと入れ替える（A面/B面）
function flipDials() {
  slots = DIAL_ORDER.filter((k) => !slots.includes(k)).slice(0, 2);
  saveSlots();
}
// ⋮ボタン: その枠に表示するメーターを選ぶ（もう一方の枠に出ていれば入れ替え）
function pickDial(slot) {
  const box = $('pickOptions');
  box.innerHTML = '';
  for (const key of DIAL_ORDER) {
    const b = document.createElement('button');
    b.textContent = tx(METRICS[key].label);
    if (slots[slot] === key) b.className = 'current';
    b.addEventListener('click', () => {
      const other = 1 - slot;
      if (slots[other] === key) slots[other] = slots[slot];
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
    [L('アイドルスイッチ', 'Idle Switch'), d.idleSwitch ? 'ON' : 'OFF', 'idleSwitch'],
    [L('パーキング/ニュートラルスイッチ', 'Park/Neutral Switch'), d.parkNeutral ? 'ON' : 'OFF', 'parkNeutral'],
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
  if (screen !== 'live') return;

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
  if (logger.cur) line.textContent = t('recording', logger.cur.name);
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
function tickClock() { $('clock').textContent = formatClock(new Date()); }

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
        const ok = await queueCommand(cmd, `${a.label.ja} ${text}`);
        showActuatorResult(t(ok ? 'actDone' : 'actFailed', tx(a.label)), ok);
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
  for (const b of document.querySelectorAll('.pick')) b.addEventListener('click', () => pickDial(Number(b.dataset.slot)));
  // 木目の背景を左右にスワイプすると、表示中でない2つのメーターに入れ替え
  // （メーター自体は誤タッチで切り替わらないよう対象外。Android版と同じ）
  let swipeStartX = null;
  $('viewAnalog').addEventListener('touchstart', (e) => {
    swipeStartX = e.target.closest('.gauge, button') ? null : e.touches[0].clientX;
  }, { passive: true });
  $('viewAnalog').addEventListener('touchend', (e) => {
    if (swipeStartX == null) return;
    if (Math.abs(e.changedTouches[0].clientX - swipeStartX) >= SWIPE_THRESHOLD_PX) flipDials();
    swipeStartX = null;
  });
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
  $('btnClearLog').addEventListener('click', () => { logLines.length = 0; $('log').textContent = ''; });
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

init();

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
  const idling = d.rpm > 0 && d.rpm <= LEARN.MAX_IDLE_RPM && d.idleSwitch;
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
