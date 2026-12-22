# Planejador de Voo Mini 5 Pro — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App web instalável (PWA), 100% em português, para planejar missões do DJI Mini 5 Pro com prévia 3D sobre o relevo e exportação `.kmz` para o DJI Fly.

**Architecture:** Núcleo puro em TypeScript (cálculos, geração de rotas, estatísticas, divisão em partes, exportação KMZ), sem dependência do mapa e todo testado com Vitest. Por cima, uma camada de mapa (Mapbox GL JS v3 + Mapbox GL Draw + camada three.js para o 3D) e uma interface em DOM simples. Missões salvas em IndexedDB; sem servidor.

**Tech Stack:** Vite + TypeScript, Vitest, Mapbox GL JS v3, @mapbox/mapbox-gl-draw, three.js, @turf/turf, JSZip, idb-keyval, vite-plugin-pwa. Hospedagem estática (GitHub Pages).

**Spec:** `docs/superpowers/specs/2026-12-21-planejador-voo-mini5pro-design.md`

## Global Constraints

- Todo texto visível ao usuário em português do Brasil, vindo de `src/i18n/pt.ts` (nada de string solta em inglês na interface).
- Unidades métricas: m, m/s, ha, m², cm/px, min.
- Alturas sempre **relativas ao ponto de decolagem**.
- Altura máxima padrão **120 m**; acima disso, aviso claro (exportar exige confirmação).
- Custo zero: sem servidor próprio; Mapbox só na cota grátis; token público `pk.` colado pelo usuário em Configurações e salvo no aparelho (nunca no código).
- O mapa Mapbox é criado **uma única vez por sessão** (não recriar ao trocar de tela).
- Perfil do drone isolado em `src/drone/mini5pro.ts` (outros drones no futuro).
- Câmera (a confirmar com EXIF real): sensor 13,2 × 8,8 mm, focal 8,8 mm, imagem 8192 × 6144 px. Lado longo da foto **transversal** à direção de voo.
- Fora da v1: controle do drone, processamento de fotos, contas/nuvem, missão combinada, Fachada, Corredor, acompanhar terreno automático, download de mapa offline.
- Números digitados aceitam vírgula decimal ("3,5" = 3.5).
- **Segurança (pedido do usuário: o drone é caro):** velocidade de missão limitada a **10 m/s** (o app recusa acima); ponto **abaixo de 15 m do terreno bloqueia a exportação** (só libera com confirmação explícita, ponto a ponto); todo KMZ exportado é **relido pelo próprio app e comparado com a prévia** — qualquer diferença bloqueia o download; nenhuma etapa é dada como pronta sem teste automático passando.

## Review Focus

1. **Token Mapbox ausente ou inválido** → o app abre mesmo assim, mostra a tela Configurações com mensagem em português; missões salvas, números e exportação continuam funcionando sem mapa. (Teste na Tarefa 8.)
2. **Polígono inválido** (menos de 3 pontos, auto-intersectado, ou menor que uma foto) → mensagem em português, nunca uma missão vazia ou travada. (Teste na Tarefa 3.)
3. **Vírgula decimal** nos campos ("3,5", "48,0") → lida como número; texto inválido mantém o valor anterior e marca o campo. (Teste na Tarefa 1.)
4. **Arquivo de missão corrompido ou de versão desconhecida** ao importar → erro em português, nada do que já está salvo é perdido. (Teste na Tarefa 7.)
5. **Altura > 120 m ou altura sobre o terreno < 15 m** em qualquer ponto → aviso na prévia e confirmação antes de exportar. (Testes nas Tarefas 6 e 10.)

---

## Estrutura de arquivos

```
index.html
vite.config.ts               # Vite + PWA + Vitest
src/
  main.ts                    # monta a interface, liga módulos
  i18n/pt.ts                 # todos os textos + parseNumberPt()
  drone/mini5pro.ts          # perfil câmera/drone
  calc/photogrammetry.ts     # GSD, área no chão, espaçamentos
  mission/types.ts           # modelo de dados da missão
  mission/area.ts            # Área e Grade dupla
  mission/orbit.ts           # Órbita
  mission/waypoints.ts       # Waypoints livre + ações
  mission/build.ts           # Mission -> FlightPath
  mission/stats.ts           # comprimento, fotos, tempo, baterias
  mission/split.ts           # divide em partes
  mission/safety.ts          # avisos de altura
  store/db.ts                # IndexedDB + exportar/importar JSON
  map/map.ts                 # cria o mapa (satélite + relevo)
  map/draw.ts                # desenho de polígono/pontos/decolagem
  map/preview3d.ts           # rota 3D + drone animado (three.js)
  export/wpml.ts             # gera KMZ (após receber modelo real)
  ui/*.ts                    # painéis: modo, parâmetros, números, configurações, missões, exportar
tests/                       # espelha src/
tests/fixtures/dji-fly-mini5pro.kmz   # modelo real (vindo do usuário)
```

## Tipos centrais (definidos na Tarefa 3, usados por todas)

```ts
type LngLat = [number, number];
type MissionMode = 'area' | 'gradeDupla' | 'orbita' | 'waypoints';
type ActionType = 'foto' | 'girar' | 'inclinarCamera' | 'esperar' | 'iniciarGravacao' | 'pararGravacao';
interface WaypointAction { type: ActionType; value?: number } // girar: graus; inclinarCamera: graus; esperar: s
interface MissionParams {
  altitudeM: number; frontOverlapPct: number; sideOverlapPct: number;
  angleDeg: number; gimbalPitchDeg: number; speedMs: number; marginM: number;
}
interface Mission {
  id: string; name: string; mode: MissionMode; updatedAt: number;
  takeoff: LngLat | null;
  polygon: LngLat[] | null;                 // area / gradeDupla
  orbit: { center: LngLat; radiusM: number; points: number; extraRingAltitudesM: number[] } | null; // anéis extras em outras alturas
  waypoints: { pos: LngLat; altitudeM: number; actions: WaypointAction[] }[]; // waypoints
  params: MissionParams;
}
interface FlightPoint { pos: LngLat; altitudeM: number; headingDeg: number | null; gimbalPitchDeg: number; actions: WaypointAction[] }
interface FlightPath { points: FlightPoint[]; photoIntervalM: number | null } // null = só fotos por ação
type BuildResult = { ok: true; path: FlightPath } | { ok: false; error: string } // error = texto pt
```

---

### Task 1: Projeto base, textos em português e perfil do drone

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.ts`, `src/i18n/pt.ts`, `src/drone/mini5pro.ts`, `.gitignore`
- Test: `tests/i18n/pt.test.ts`, `tests/drone/mini5pro.test.ts`

**Interfaces:**
- Produces: `t` (objeto de textos, chaves em camelCase); `parseNumberPt(text: string): number | null`; `MINI5PRO: { sensorWidthMm: 13.2; sensorHeightMm: 8.8; focalMm: 8.8; imageWidthPx: 8192; imageHeightPx: 6144; maxSpeedMs: 15; maxWaypoints: 200; batteryMinutes: 20; maxAltitudeM: 120; minAglM: 15 }` (`maxWaypoints` e `maxSpeedMs` marcados `// A CONFIRMAR com KMZ real`).

- [ ] **Step 1:** `git init`; `npm create vite@latest . -- --template vanilla-ts`; instalar `vitest`, `@turf/turf`, `jszip`, `idb-keyval`, `mapbox-gl`, `@mapbox/mapbox-gl-draw`, `three`, `vite-plugin-pwa`, `fake-indexeddb`. `index.html` com `lang="pt-BR"` e título "Planejador de Voo".
- [ ] **Step 2: Testes que falham**

```ts
test('vírgula decimal', () => { expect(parseNumberPt('3,5')).toBe(3.5); expect(parseNumberPt('48')).toBe(48); expect(parseNumberPt(' 1.234,5 ')).toBe(1234.5); });
test('texto inválido', () => { expect(parseNumberPt('abc')).toBeNull(); expect(parseNumberPt('')).toBeNull(); });
test('perfil', () => { expect(MINI5PRO.maxAltitudeM).toBe(120); expect(MINI5PRO.focalMm).toBe(8.8); });
```
- [ ] **Step 3:** `npx vitest run` → FAIL (módulos inexistentes).
- [ ] **Step 4:** Implementar `pt.ts` (com `parseNumberPt`: remove espaços, se houver vírgula trata ponto como milhar) e `mini5pro.ts`.
- [ ] **Step 5:** `npx vitest run` → PASS. `npm run build` → sem erro.
- [ ] **Step 6:** Commit `"projeto base, textos pt e perfil Mini 5 Pro"`.

### Task 2: Cálculos de fotogrametria

**Files:** Create `src/calc/photogrammetry.ts`; Test `tests/calc/photogrammetry.test.ts`

**Interfaces:**
- Consumes: `MINI5PRO`
- Produces: `gsdCmPerPx(altitudeM: number, cam = MINI5PRO): number`; `footprintM(altitudeM, cam?): { acrossM: number; alongM: number }` (across = lado longo); `lineSpacingM(altitudeM, sideOverlapPct, cam?): number`; `photoSpacingM(altitudeM, frontOverlapPct, cam?): number`.

- [ ] **Step 1: Testes**

```ts
test('GSD a 48 m', () => expect(gsdCmPerPx(48)).toBeCloseTo(0.879, 3));
test('área no chão a 48 m', () => expect(footprintM(48)).toEqual({ acrossM: 72, alongM: 48 }));
test('espaçamentos 83/75 a 48 m', () => { expect(photoSpacingM(48, 83)).toBeCloseTo(8.16, 2); expect(lineSpacingM(48, 75)).toBeCloseTo(18, 6); });
test('sobreposição fora de 0–95% lança erro', () => expect(() => lineSpacingM(48, 99)).toThrow());
```
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar (GSD = sensorW·h / (focal·imageW) ×100). **Step 4:** Rodar → PASS. **Step 5:** Commit.

### Task 3: Modelo de missão e modo Área / Grade dupla

**Files:** Create `src/mission/types.ts`, `src/mission/area.ts`; Test `tests/mission/area.test.ts`

**Interfaces:**
- Consumes: `lineSpacingM`, `photoSpacingM`, `t`
- Produces: tipos centrais (acima); `defaultParams(mode: MissionMode): MissionParams` (área: 48 m, 83/75, 0°, gimbal −90°, 5 m/s, margem 0; gradeDupla: igual com gimbal **−60°**); `buildArea(polygon: LngLat[], p: MissionParams): BuildResult`; `buildGradeDupla(polygon, p): BuildResult` (= área em `angleDeg` seguida de área em `angleDeg+90`).

Algoritmo das faixas: projetar o polígono num sistema métrico local (turf), girar por `−angleDeg`, cobrir a largura com faixas a cada `lineSpacingM`, **primeira faixa a meio espaçamento da borda**, nº de faixas = `ceil(largura / espaçamento)`, recortar cada faixa no polígono expandido por `marginM`, alternar o sentido (zigue-zague), girar de volta. Pontos = início e fim de cada faixa; `photoIntervalM = photoSpacingM`.

- [ ] **Step 1: Testes**

```ts
const sq100 = quadradoDeLado(100, [-44.2, -2.55]); // helper de teste: quadrado de 100 m em São Luís
test('6 faixas, 12 pontos, zigue-zague', () => { const r = buildArea(sq100, defaultParams('area')); expect(r.ok && r.path.points.length).toBe(12); /* faixas 1 e 2 com sentidos opostos */ });
test('intervalo de foto', () => { const r = buildArea(sq100, defaultParams('area')); expect(r.ok && r.path.photoIntervalM).toBeCloseTo(8.16, 2); });
test('grade dupla dobra as faixas e usa -60°', () => { const r = buildGradeDupla(sq100, defaultParams('gradeDupla')); expect(r.ok && r.path.points.length).toBe(24); expect(r.ok && r.path.points[0].gimbalPitchDeg).toBe(-60); });
test('polígono com 2 pontos', () => expect(buildArea(sq100.slice(0, 2), defaultParams('area'))).toEqual({ ok: false, error: t.erroPoligonoPoucosPontos }));
test('polígono auto-intersectado', () => expect(buildArea(gravataBorboleta, defaultParams('area')).ok).toBe(false));
test('polígono menor que uma foto', () => expect(buildArea(quadradoDeLado(5, [-44.2, -2.55]), defaultParams('area'))).toEqual({ ok: false, error: t.erroPoligonoPequeno }));
```
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit.

### Task 4: Modo Órbita e Waypoints livre

**Files:** Create `src/mission/orbit.ts`, `src/mission/waypoints.ts`; Test `tests/mission/orbit.test.ts`, `tests/mission/waypoints.test.ts`

**Interfaces:**
- Produces: `buildOrbit(o: NonNullable<Mission['orbit']>, p: MissionParams): BuildResult` (um anel em `p.altitudeM` e mais um por item de `extraRingAltitudesM`, em ordem; padrão 36 pontos por anel, sentido horário, `headingDeg` apontando para o centro, `photoIntervalM` = null e ação `foto` em cada ponto); `buildWaypoints(wps: Mission['waypoints'], p: MissionParams): BuildResult` (copia altura e ações de cada ponto; `headingDeg` = null salvo ação `girar`).

- [ ] **Step 1: Testes**

```ts
test('pontos no raio', () => { const r = buildOrbit({ center: c, radiusM: 50, points: 36, extraRingAltitudesM: [] }, p); r.ok && r.path.points.forEach(pt => expect(distM(pt.pos, c)).toBeCloseTo(50, 0)); });
test('2 anéis → 72 pontos, 2º anel na altura extra', () => { /* extraRingAltitudesM: [70] → points[36].altitudeM === 70 */ });
test('ponto a leste mira oeste', () => { /* ponto de azimute 90° tem headingDeg ≈ 270 */ });
test('raio < 5 m ou pontos < 3 → erro pt', () => expect(buildOrbit({ center: c, radiusM: 2, points: 36, extraRingAltitudesM: [] }, p).ok).toBe(false));
test('waypoints vazios → erro pt', () => expect(buildWaypoints([], p)).toEqual({ ok: false, error: t.erroSemPontos }));
test('ações preservadas', () => { const r = buildWaypoints([{ pos: c, altitudeM: 30, actions: [{ type: 'esperar', value: 3 }] }, { pos: c2, altitudeM: 40, actions: [] }], p); expect(r.ok && r.path.points[0].actions[0]).toEqual({ type: 'esperar', value: 3 }); });
```
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit.

### Task 5: Montagem, estatísticas e divisão em partes

**Files:** Create `src/mission/build.ts`, `src/mission/stats.ts`, `src/mission/split.ts`; Tests correspondentes.

**Interfaces:**
- Produces: `buildMission(m: Mission): BuildResult` (escolhe pelo `mode`); `missionStats(path: FlightPath, p: MissionParams, polygon: LngLat[] | null): { lengthM: number; areaM2: number | null; photos: number; minutes: number; batteries: number; gsdCm: number }`; `splitPath(path: FlightPath, p: MissionParams, cam = MINI5PRO): FlightPath[]`.

Regras: comprimento inclui decolagem→1º ponto e último→decolagem se `takeoff` existir; `photos` = `ceil(lengthDasFaixas / photoIntervalM)` + nº de ações `foto`; `minutes` = comprimento/velocidade/60 + soma das ações `esperar`/60; `batteries` = `ceil(minutes / batteryMinutes)`. `splitPath` corta quando a parte passa de `batteryMinutes` **ou** de `maxWaypoints` pontos, sempre num ponto existente (nunca no meio de uma faixa).

- [ ] **Step 1: Testes**

```ts
test('stats quadrado 100 m', () => { /* 6 faixas de 100 m + 5 transições de 18 m = 690 m; a 5 m/s → 2,3 min; 1 bateria */ });
test('divide por bateria', () => { /* caminho de 9000 m a 5 m/s = 30 min, bateria 20 min → 2 partes, cada uma ≤ 20 min */ });
test('divide por maxWaypoints', () => { /* 450 pontos, limite 200 → 3 partes */ });
test('missão pequena → 1 parte', () => expect(splitPath(pequeno, p)).toHaveLength(1));
test('velocidade acima de 10 m/s → erro pt', () => expect(buildMission({ ...m, params: { ...m.params, speedMs: 12 } })).toEqual({ ok: false, error: t.erroVelocidadeMax }));
```
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit.

### Task 6: Avisos de altura

**Files:** Create `src/mission/safety.ts`; Test `tests/mission/safety.test.ts`

**Interfaces:**
- Produces: `heightWarnings(path: FlightPath, takeoff: LngLat, groundElevM: (p: LngLat) => number | null, cam = MINI5PRO): { index: number; kind: 'acimaMax' | 'abaixoMin'; aglM: number }[]`. AGL no ponto = cotaDecolagem + altitudeM − cotaDoTerreno. `acimaMax` se `altitudeM > maxAltitudeM`; `abaixoMin` se AGL < `minAglM`. Se a cota for `null`, sem aviso de AGL para aquele ponto.

- [ ] **Step 1: Testes**

```ts
test('morro de 40 m sob voo a 48 m → abaixoMin', () => { /* elev decolagem 0, ponto com elev 40 → AGL 8 */ expect(w[0]).toMatchObject({ kind: 'abaixoMin', aglM: 8 }); });
test('130 m → acimaMax', () => {});
test('terreno plano a 48 m → sem avisos', () => expect(heightWarnings(path, t0, () => 0)).toEqual([]));
test('cota indisponível → ignora AGL', () => {});
```
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit.

### Task 7: Salvar, abrir, exportar e importar missões

**Files:** Create `src/store/db.ts`; Test `tests/store/db.test.ts` (com `fake-indexeddb/auto`)

**Interfaces:**
- Produces: `saveMission(m: Mission): Promise<void>`; `listMissions(): Promise<Mission[]>` (mais recente primeiro); `deleteMission(id: string): Promise<void>`; `exportMissionJson(m: Mission): string` (`{ app: 'planejador-voo', version: 1, mission }`); `importMissionJson(text: string): { ok: true; mission: Mission } | { ok: false; error: string }` (importada ganha `id` novo; nunca sobrescreve).

- [ ] **Step 1: Testes**: salvar→listar devolve igual; exportar→importar devolve missão equivalente com id diferente; JSON quebrado → `{ ok:false, error: t.erroArquivoInvalido }`; `version: 99` → `t.erroVersaoDesconhecida`; após import com erro, `listMissions()` continua com o mesmo conteúdo.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar com `idb-keyval`. **Step 4:** PASS. **Step 5:** Commit.

### Task 8: Mapa, Configurações e token Mapbox

**Files:** Create `src/map/map.ts`, `src/ui/settings.ts`, `src/ui/shell.ts`; Modify `src/main.ts`; Test `tests/ui/settings.test.ts` (jsdom)

**Interfaces:**
- Produces: `getToken(): string | null` / `setToken(t: string): void` (localStorage `mapboxToken`); `isValidTokenFormat(t: string): boolean` (começa com `pk.`); `createMap(container: HTMLElement, token: string): Promise<mapboxgl.Map>` (estilo `mapbox://styles/mapbox/satellite-streets-v12`, terrain `mapbox://mapbox.mapbox-terrain-dem-v1` com exaggeration 1, centro inicial na posição do GPS ou São Luís/MA); `groundElevation(map, p: LngLat): number | null` (usa `map.queryTerrainElevation`). Shell: barra inferior com abas **Mapa · Missões · Exportar · Configurações**; o mapa é criado uma vez e escondido/mostrado.

- [ ] **Step 1: Testes**: sem token → shell abre na aba Configurações com `t.avisoSemToken`; token `sk.xxx` → recusado com `t.erroTokenFormato`; abas Missões e Exportar funcionam sem mapa. Falha de carga do mapa (evento `error` 401) → mensagem `t.erroTokenInvalido` e volta para Configurações.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar; Configurações inclui passo a passo em português para criar a conta grátis no Mapbox, criar token público restrito à URL do app e ligar alerta de uso. **Step 4:** PASS. **Step 5:** Verificação manual: `npm run dev`, colar token real, ver satélite e relevo ao inclinar (Ctrl+arrastar). **Step 6:** Commit.

### Task 9: Desenho, parâmetros e números ao vivo

**Files:** Create `src/map/draw.ts`, `src/ui/modePanel.ts`, `src/ui/paramsPanel.ts`, `src/ui/statsPanel.ts`, `src/ui/missionsPanel.ts`; Tests `tests/ui/paramsPanel.test.ts`, `tests/ui/statsPanel.test.ts`

**Interfaces:**
- Consumes: `buildMission`, `missionStats`, `splitPath`, `saveMission`, `listMissions`, `parseNumberPt`, `defaultParams`
- Produces: estado único `currentMission: Mission` com `onMissionChange(cb)`; `draw.ts` liga Mapbox GL Draw (polígono para área/gradeDupla; ponto central + raio arrastável para órbita; pontos para waypoints) e um marcador **Decolagem** arrastável com botão "Usar minha posição (GPS)"; decolagem padrão = 1º ponto/vértice.

Painel de números mostra: GSD (cm/px, 2 casas), área (ha se ≥ 1 ha, senão m²), comprimento (m/km), fotos, tempo (min), baterias e "Parte X de N" quando dividido. Erro de `BuildResult` aparece no lugar dos números, em vermelho.

- [ ] **Step 1: Testes**: digitar "3,5" na velocidade → `params.speedMs === 3.5`; digitar "abc" → valor anterior mantido e campo com classe `invalido`; trocar modo para gradeDupla aplica gimbal −60°; números do quadrado de 100 m batem com a Tarefa 5; área de 25.000 m² mostra "2,50 ha".
- [ ] **Step 2:** FAIL. **Step 3:** Implementar; botões grandes (≥ 44 px), tema escuro com acento âmbar. Painel Waypoints: lista de pontos com altura e ações (adicionar/remover). Painel Missões: lista, abrir, renomear, apagar, exportar/importar `.json`. Salvamento automático 1 s após cada mudança. **Step 4:** PASS. **Step 5:** Verificação manual no iPhone (Safari) e no computador: desenhar área, ver números mudarem ao mexer na altura. **Step 6:** Commit.

### Task 10: Prévia 3D

**Files:** Create `src/map/preview3d.ts`, `src/ui/previewControls.ts`; Test `tests/map/preview3d.test.ts`

**Interfaces:**
- Consumes: `FlightPath[]` (partes), `heightWarnings`, `groundElevation`
- Produces: `toWorldPoints(parts: FlightPath[], takeoffElevM: number): { pos: LngLat; absAltM: number; part: number }[]` (absAlt = cota decolagem + altitudeM) — puro e testado; `showPreview(map, parts, takeoff)` / `hidePreview(map)`; controles **Play/Pausa**, velocidade **1× 2× 5× 10×**, e botão "Ver de cima / Ver em 3D" (pitch 0 ↔ 60).

Desenho: custom layer three.js (padrão do exemplo oficial Mapbox "Add a 3D model with three.js"): linha da rota na altura absoluta, uma cor por parte (âmbar, ciano, magenta, verde…), linhas verticais finas até o chão a cada ponto, drone (esfera/ícone simples) percorrendo a rota no tempo real ÷ velocidade escolhida. Pontos com aviso de `heightWarnings` em vermelho, e lista de avisos acima dos controles ("Ponto 12: só 8 m acima do terreno").

- [ ] **Step 1: Testes**: `toWorldPoints` soma cota da decolagem; partes numeradas em ordem; posição do drone em `t` (função `dronePositionAt(points, speedMs, tSec)`) interpola corretamente no meio de um trecho.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Verificação manual: missão numa área com morro, ver rota acima do relevo e aviso vermelho onde fica baixa. **Step 6:** Commit.

### Task 11: Instalável no iPhone (PWA)

**Files:** Modify `vite.config.ts`; Create `public/icons/*` (192, 512, apple-touch 180), `src/ui/installHint.ts`

- [ ] **Step 1:** Configurar `vite-plugin-pwa` (nome "Planejador de Voo", `lang: 'pt-BR'`, `display: 'standalone'`, tema `#111`, cache dos arquivos do app; **não** guardar tiles do Mapbox no cache).
- [ ] **Step 2:** Dica única no Safari: "Toque em Compartilhar › Adicionar à Tela de Início".
- [ ] **Step 3:** Verificação: `npm run build && npx vite preview`; Lighthouse PWA instalável; com rede desligada o app abre, lista missões, mostra números e exporta (mapa fica indisponível com aviso `t.avisoSemInternet`).
- [ ] **Step 4:** Commit.

### Task 12: Exportar KMZ para o DJI Fly — **BLOQUEADA até receber o KMZ modelo**

**Files:** Create `src/export/wpml.ts`, `src/ui/exportPanel.ts`, `tests/fixtures/dji-fly-mini5pro.kmz`; Test `tests/export/wpml.test.ts`

**Pré-requisito:** o usuário envia um `.kmz` criado no DJI Fly com o Mini 5 Pro (Arquivos › DJI Fly › wayline_mission › pasta mais recente) e, se possível, uma foto com EXIF. Antes de codar: descompactar o modelo, anotar `droneEnumValue`/`droneSubEnumValue`, `payloadEnumValue`, campos de `missionConfig`, ações aceitas (`takePhoto`, `rotateYaw`, `gimbalRotate`, `hover`, `startRecord`, `stopRecord`), modo de altura e de heading usados; atualizar `MINI5PRO.maxWaypoints`/`maxSpeedMs` e a câmera se o EXIF divergir. Registrar no plano o que o DJI Fly não aceitar e aplicar a regra do projeto (aproximar + aviso).

**Interfaces:**
- Produces: `buildKmz(part: FlightPath, p: MissionParams, takeoff: LngLat): Promise<Blob>` (zip com `wpmz/template.kml` + `wpmz/waylines.wpml`, estrutura igual à do modelo); `kmzFileName(code: string | null, missionName: string, part: number, total: number): string` (com código → `<código>.kmz`; sem código → `<nome>-parte-<n>-de-<N>.kmz`).

- Produces também: `parseKmz(blob: Blob): Promise<FlightPath>` (lê de volta o KMZ gerado) e `compareToPreview(a: FlightPath, b: FlightPath): string[]` (lista de diferenças em pt; tolerância 0,5 m na posição, 0,1 m na altura, 0,1 m/s na velocidade). Download só liberado com lista vazia.

- [ ] **Step 1: Testes**: ida-e-volta `parseKmz(await buildKmz(x))` ≈ `x` para os 4 modos (sem diferenças); um KMZ adulterado (altura trocada) gera diferença e bloqueia; KMZ gerado contém os mesmos arquivos e os mesmos enums do modelo; nº de `<Placemark>` = nº de pontos; altitude e velocidade corretas; ação `foto` vira `takePhoto`; `photoIntervalM` vira o gatilho por distância do modelo (ou fotos por ponto, se o DJI Fly não aceitar); `kmzFileName('ABC-123', 'Lote 4', 1, 1) === 'ABC-123.kmz'`.
**Bloqueio obrigatório (decidido na execução):** antes de liberar qualquer download, rodar `buildMission` de novo sobre a missão salva (arquivos importados podem trazer velocidade 50), e `heightWarnings` + `sampledClearanceWarnings` (src/map/previewMath.ts) + `partBudgetWarnings`; qualquer `abaixoMin`/`semRelevo`/parte acima da bateria bloqueia (libera só com confirmação explícita por item, exceto `semRelevo` e velocidade, que bloqueiam sempre). O guia avisa que o relevo não inclui árvores, postes e prédios. Incluir o tempo de subida/descida vertical nas estimativas de bateria (`missionStats`, `splitPath`, `partBudgetWarnings`).

- [ ] **Step 2:** FAIL. **Step 3:** Implementar. Painel Exportar: uma linha por parte com campo "Código do arquivo do DJI Fly" + botão "Baixar .kmz"; bloqueio se houver `abaixoMin` (libera só com confirmação por ponto); **checklist pré-voo** obrigatório antes do primeiro download do dia (bateria carregada, hélices, local aberto, Ponto de Retorno atualizado, altura de Retorno acima dos obstáculos, rota conferida no mapa do DJI Fly, dedo pronto no botão Pausa); guia em português com os 4 passos do projeto e o alerta de que atualização do DJI Fly pode quebrar o método. **Step 4:** PASS. **Step 5:** Commit.

### Task 13: Publicação e escada de testes de voo

Regra: **só sobe um degrau depois que o anterior deu certo.** Qualquer diferença entre o que o DJI Fly mostra/voa e a prévia → para, corrige, volta ao degrau 1.

- [ ] **Step 1:** Criar repositório no GitHub (com aprovação do usuário), `base` do Vite = nome do repo, workflow do GitHub Pages; publicar. Usuário restringe o token Mapbox à URL publicada.
- [ ] **Step 2 — Degrau 1, sem decolar:** carregar cada tipo de missão no DJI Fly e comparar a rota desenhada no mapa do DJI Fly com a prévia do app (posição, nº de pontos, altura, velocidade). Nenhum voo.
- [ ] **Step 3 — Degrau 2, rota mínima:** campo aberto, sem árvores/fios, 2 pontos a 60 m, 3 m/s, drone sempre à vista, dedo no Pausa. Conferir se para e retorna como esperado.
- [ ] **Step 4 — Degrau 3, Área pequena:** ≈ 50 × 50 m a 50 m, 4 m/s. Conferir rota, fotos tiradas (quantidade ≈ prevista), altura no EXIF.
- [ ] **Step 5 — Degrau 4, Órbita:** raio ≥ 40 m em volta de um ponto sem obstáculos, 60 m.
- [ ] **Step 6 — Degrau 5, Waypoints com ações e Grade dupla.**
- [ ] **Step 7:** Só então missão de trabalho real. Ajustar o que os voos mostrarem; commit final.

Observação para o usuário: quem pilota é sempre o DJI Fly — retorno automático por bateria baixa ou perda de sinal e o botão Pausa continuam valendo. O desvio de obstáculos durante rotas de waypoint pode ser limitado no DJI Fly; por isso as rotas de teste são altas e em área aberta.
