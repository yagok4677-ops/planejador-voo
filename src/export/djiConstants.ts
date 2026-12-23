/**
 * TODOS os valores específicos do drone / do DJI Fly usados no KMZ (DJI WPML) ficam AQUI.
 *
 * !!! NENHUM destes valores foi conferido com um KMZ real criado pelo DJI Fly com o SEU Mini 5 Pro. !!!
 * Todos: "A CONFIRMAR com KMZ real do Mini 5 Pro". Assim que houver o arquivo real, comparar campo a campo
 * e corrigir aqui (e só aqui). Fontes consultadas em 2026-12-22:
 *
 *  [DJI-WL]  DJI Cloud API — WPML waylines.wpml
 *            https://developer.dji.com/doc/cloud-api-tutorial/en/api-reference/dji-wpml/waylines-wpml.html
 *            (fonte: https://github.com/dji-sdk/Cloud-API-Doc/blob/master/docs/en/60.api-reference/00.dji-wpml/30.waylines-wpml.md)
 *  [DJI-CE]  DJI Cloud API — WPML Common Elements
 *            https://developer.dji.com/doc/cloud-api-tutorial/en/api-reference/dji-wpml/common-element.html
 *            (fonte: .../00.dji-wpml/40.common-element.md no mesmo repositório)
 *  [DJI-TK]  DJI Cloud API — WPML template.kml
 *            https://developer.dji.com/doc/cloud-api-tutorial/en/api-reference/dji-wpml/template-kml.html
 *  [FP]      FlyPath (plugin QGIS, gera KMZ para DJI Fly; escritor "consumer" feito a partir de uma missão
 *            nativa Mini 4 Pro + DJI RC 2; perfis Mini 4 Pro e Mini 5 Pro):
 *            https://github.com/dronnix-io/flypath_engine/blob/2d067a885cf0e67a4a78271b9c4888421279fdc7/src/flypath_engine/wpml/consumer.py
 *            https://github.com/dronnix-io/flypath_engine/blob/2d067a885cf0e67a4a78271b9c4888421279fdc7/src/flypath_engine/profiles/drones.json
 *            Relatos de campo com Mini 5 Pro: https://github.com/dronnix-io/FlyPath/issues/7 e /issues/13
 *  [HOT]     HOT drone-flightplan (gera KMZ para Mini 4 Pro / DJI Fly; traz um trecho comentado com author "fly"):
 *            https://github.com/hotosm/drone-flightplan/blob/main/drone_flightplan/wpml.py
 *
 * Nenhuma documentação OFICIAL da DJI lista o Mini 4 Pro nem o Mini 5 Pro (o DJI Fly não tem SDK de WPML);
 * os valores de drone abaixo vêm de projetos da comunidade.
 */

/**
 * Namespace do prefixo `wpml:`. A doc oficial usa http://www.dji.com/wpmz/1.0.2 [DJI-WL]; o [FP] afirma que a
 * missão nativa do DJI Fly (Mini 4 Pro + RC 2) usa http://www.uav.com/wpmz/1.0.2 e é o que ele grava por padrão
 * para Mini 4/5 Pro; o trecho do [HOT] (DJI Fly, 2023) usa dji.com. Usamos o do [FP] (mais recente, com relatos de
 * voo no Mini 5 Pro). A leitura aceita os dois. A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
export const WPML_NAMESPACE = 'http://www.uav.com/wpmz/1.0.2';
export const WPML_NAMESPACES_ACEITOS = ['http://www.uav.com/wpmz/1.0.2', 'http://www.dji.com/wpmz/1.0.2'] as const;

/**
 * droneEnumValue. NÃO há valor oficial público para o Mini 5 Pro. 68 = valor da missão nativa do Mini 4 Pro
 * ([FP] "native RC2 mission dump"; [HOT] trecho comentado do DJI Fly) e que o [FP] usa também para o Mini 5 Pro
 * ("community-verified", teste test_known_enum_values_are_stable). >>> VALOR DO MINI 4 PRO, USADO NO MINI 5 PRO <<<
 * A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
export const DRONE_ENUM_VALUE = 68;

/** droneSubEnumValue: 0 nos dois projetos ([FP], [HOT]). Valor do Mini 4 Pro. A CONFIRMAR com KMZ real do Mini 5 Pro. */
export const DRONE_SUB_ENUM_VALUE = 0;

/**
 * payloadEnumValue: a missão do DJI Fly (segundo [FP] e [HOT]) NÃO tem <wpml:payloadInfo>; a doc oficial só lista
 * câmeras enterprise [DJI-CE]. Por isso NÃO gravamos payloadInfo (null = omitir). A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
export const PAYLOAD_ENUM_VALUE: number | null = null;

/** payloadPositionIndex nas ações de câmera: 0 = gimbal principal [DJI-CE]; [FP]/[HOT] usam 0. A CONFIRMAR com KMZ real do Mini 5 Pro. */
export const PAYLOAD_POSITION_INDEX = 0;

/**
 * flyToWaylineMode = `safely`: "decola, sobe até a altura do 1º waypoint e então voa nivelado até ele" [DJI-WL] —
 * igual ao modelo da prévia (subida vertical na decolagem, depois reto). [FP] e [HOT] usam `safely` no DJI Fly.
 * A doc descreve o comportamento do M300/M30; no Mini 5 Pro, A CONFIRMAR com KMZ real do Mini 5 Pro (e na escada de testes).
 */
export const FLY_TO_WAYLINE_MODE = 'safely';

/**
 * finishAction = `goHome` (volta para casa ao terminar) [DJI-WL]. É a opção mais segura, mas NÃO é igual à prévia:
 * no RTH o drone sobe (ou fica) na altura de RTH configurada no DJI Fly antes de voltar, e não na altura do último
 * ponto. O guia avisa: confira a altura de RTH no DJI Fly antes de voar. A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
export const FINISH_ACTION = 'goHome';

/**
 * Perda de sinal do controle: exitOnRCLost = `executeLostAction` + executeRCLostAction = `goBack` (sai da missão e
 * volta para a decolagem) [DJI-WL]. Mais seguro que `goContinue` (continuar sem sinal). [FP] grava assim quando o
 * usuário escolhe "Return to Home". A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
export const EXIT_ON_RC_LOST = 'executeLostAction';
export const EXECUTE_RC_LOST_ACTION = 'goBack';

/**
 * globalTransitionalSpeed (velocidade da ida até o 1º ponto e da retomada após interrupção [DJI-WL]) =
 * min(velocidade da missão, 5 m/s). 5 m/s é o teto que o [FP] grava para o DJI Fly (min(speed, 5.0)) e que já voou
 * em Mini 4/5 Pro. O modelo de tempo e a prévia usam a mesma velocidade na ida (src/mission/legs.ts transitSpeedMs).
 * A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
export const TRANSITIONAL_SPEED_MAX_MS = 5;

/** Alturas relativas ao ponto de decolagem [DJI-WL] executeHeightMode / [DJI-TK] heightMode. [FP] usa no DJI Fly. A CONFIRMAR com KMZ real do Mini 5 Pro. */
export const HEIGHT_MODE = 'relativeToStartPoint';

/**
 * Curva nos pontos: `toPointAndStopWithDiscontinuityCurvature` = linha reta e para no ponto [DJI-CE], com
 * useStraightLine = 1. É o que bate com a prévia (trechos retos entre os pontos). Voado no Mini 5 Pro segundo
 * https://github.com/dronnix-io/FlyPath/issues/7. ATENÇÃO ([FP] issue #13): se a missão for SALVA de novo no DJI Fly
 * (ou sincronizada pela nuvem), o DJI Fly pode embaralhar a ordem dos pontos nesse modo — por isso os pontos vão
 * também no template.kml e o guia manda NÃO salvar/editar a missão no DJI Fly. A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
/*
 * Placemarks do template.kml: gravamos os MESMOS blocos do waylines.wpml (com wpml:executeHeight), como o [FP]
 * (dialeto da missão nativa do DJI Fly). A doc oficial do template.kml usa wpml:height / wpml:ellipsoidHeight /
 * useGlobalHeight [DJI-TK]. Se o DJI Fly reconstruir a missão a partir do template.kml (ao salvar), as alturas
 * PODEM sair diferentes — mais um motivo para NÃO editar nem salvar a missão no DJI Fly (guia + checklist).
 * A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
export const WAYPOINT_TURN_MODE = 'toPointAndStopWithDiscontinuityCurvature';
export const USE_STRAIGHT_LINE = 1;

/** Heading sem `girar`/órbita: segue a rota [DJI-CE]. Com heading definido: `smoothTransition` + ângulo [DJI-CE]; [FP] usa assim na órbita. A CONFIRMAR com KMZ real do Mini 5 Pro. */
export const HEADING_FOLLOW = 'followWayline';
export const HEADING_FIXED = 'smoothTransition';
export const HEADING_PATH_MODE = 'followBadArc';

/*
 * rotateYaw: gravamos só wpml:aircraftHeading. wpml:aircraftPathMode (clockwise/counterClockwise) é listado na doc
 * oficial apenas para M300/M350 [DJI-CE] e o app não sabe a direção atual do drone para escolher o giro mais curto;
 * por isso fica de fora (o drone escolhe o sentido). LACUNA conhecida — A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
/** Ações aceitas (nomes do [DJI-CE]). takePhoto/gimbalRotate/hover aparecem no [FP] para DJI Fly; rotateYaw/startRecord/stopRecord só na doc oficial. A CONFIRMAR com KMZ real do Mini 5 Pro. */
export const ACTION_FUNCS = {
  foto: 'takePhoto',
  girar: 'rotateYaw',
  inclinarCamera: 'gimbalRotate',
  esperar: 'hover',
  iniciarGravacao: 'startRecord',
  pararGravacao: 'stopRecord',
} as const;

/** Referência do giro da câmera: [FP] usa `aircraft` no DJI Fly (a doc oficial cita `north`). A CONFIRMAR com KMZ real do Mini 5 Pro. */
export const GIMBAL_HEADING_YAW_BASE = 'aircraft';

/**
 * Fotos por distância (photoIntervalM, modos Área/Grade dupla): o [FP] afirma que os drones do DJI Fly NÃO
 * iniciam fotos por intervalo a partir do arquivo ("Set interval capture on the drone before takeoff").
 * Por isso o KMZ NÃO leva gatilho multipleDistance; o guia/checklist manda ligar a foto por intervalo no DJI Fly.
 * A CONFIRMAR com KMZ real do Mini 5 Pro.
 */
export const INTERVAL_PHOTOS_IN_FILE = false;
