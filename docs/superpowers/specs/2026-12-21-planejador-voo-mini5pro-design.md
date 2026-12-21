# Planejador de Voo para DJI Mini 5 Pro — Projeto

Data: 2026-12-21

## Intenção e o porquê

O usuário trabalha com engenharia/topografia, voa um **DJI Mini 5 Pro** e hoje usa o **Map Pilot Pro** (Maps Made Easy) para planejar missões. O Map Pilot Pro já exporta `.kmz` para o DJI Fly, mas falta o que ele quer:

1. **Prévia 3D** do voo sobre o relevo antes de decolar.
2. **Tudo em português.**
3. **Sem mensalidade.**

O app é um planejador próprio que junta o melhor de Map Pilot Pro, Litchi, DroneDeploy, Pix4Dcapture e Dronelink, e entrega a rota como `.kmz` que o DJI Fly executa.

### Restrição que define tudo

O Mini 5 Pro **não tem suporte no DJI Mobile SDK** (dez/2026). Nenhum app de terceiros controla o drone. O único caminho é **gerar o arquivo de rota (KMZ/WPML) e o DJI Fly executar** — o mesmo que Map Pilot Pro ("export only"), Litchi Hub e Dronelink fazem.

## Objetivos (v1)

- Desenhar a missão num mapa de satélite, no computador ou no iPhone.
- Quatro modos de missão:
  - **Área** — polígono → faixas em zigue-zague automáticas (como "Normal" no Map Pilot Pro / DroneDeploy).
  - **Grade dupla** — duas passadas cruzadas a 90°, câmera inclinada, para modelo 3D (Pix4Dcapture "Double grid").
  - **Órbita** — círculo em volta de um ponto/prédio, câmera apontada para o centro, uma ou mais alturas.
  - **Waypoints livre** — pontos colocados à mão, com **ações por ponto** (tirar foto, girar o drone, inclinar câmera, esperar N s, iniciar/parar gravação) — estilo Litchi.
- Parâmetros: altura (m), sobreposição frontal/lateral (%), ângulo das faixas, inclinação da câmera, velocidade (m/s), margem além do polígono.
- Painel de números ao vivo: **GSD (cm/px)**, área (ha / m²), comprimento da rota (m), **nº de fotos**, **tempo estimado**, **nº de baterias**.
- **Prévia 3D** com relevo real e imagem de satélite: rota desenhada em 3D na altura real, drone animado percorrendo a rota (play/pausa/velocidade), aviso visual onde a altura sobre o terreno fica abaixo de um mínimo ou acima de 120 m.
- **Exportar `.kmz`** compatível com DJI Fly + guia passo a passo em português para colocar o arquivo no DJI Fly pelo iPhone.
- Salvar/abrir missões no próprio aparelho; exportar/importar missão como arquivo para passar do computador para o celular.
- Interface 100% em português, unidades métricas.
- Instalável na tela inicial do iPhone (PWA).

## Não-objetivos (v1)

- Controlar o drone ou ver telemetria ao vivo (impossível sem SDK).
- Processar fotos (ortofoto, nuvem de pontos, MDT) — fica para WebODM / Maps Made Easy / outros.
- Contas de usuário, nuvem, compartilhamento entre pessoas.
- Missão combinada (área + órbita + waypoints num voo só), modo Fachada e modo Corredor — candidatos para v2.
- Acompanhar terreno automaticamente (ajustar altura de cada ponto pelo relevo) — v2; na v1 só **avisa** no 3D.
- Outros drones além do Mini 5 Pro (o código deve isolar o perfil do drone para facilitar depois).

## Anti-objetivos (seria fracasso mesmo funcionando)

- Gerar um `.kmz` que o DJI Fly recusa ou que voa diferente do mostrado na prévia.
- Qualquer custo recorrente para o usuário.
- Texto em inglês na interface.
- Rota que mande o drone acima de 120 m sobre o ponto de decolagem sem aviso claro.

## Restrições

- **Custo zero**: hospedagem estática grátis (GitHub Pages ou Cloudflare Pages); serviços de mapa/relevo só no plano gratuito. Sem servidor próprio.
- **Plataformas**: Safari do iPhone (principal em campo) e navegador de computador (planejamento com calma).
- **Altura máxima** padrão 120 m (regra brasileira para drone recreativo/classe 3); o usuário pode mudar, com aviso.
- **Formato de saída**: KMZ no padrão DJI WPML (`wpmz/template.kml` + `wpmz/waylines.wpml`). Os valores exatos do Mini 5 Pro (enum do drone e da câmera, campos aceitos pelo DJI Fly, limite de waypoints) **devem ser copiados de uma missão real criada no DJI Fly** — ver "Dependência" abaixo.
- **Como o KMZ chega ao drone (iPhone)**: o DJI Fly não importa rotas oficialmente. O caminho conhecido (Litchi Hub / Dronelink):
  1. No DJI Fly, criar uma rota qualquer de waypoints e salvar.
  2. No app Arquivos do iPhone: `DJI Fly › wayline_mission › <pasta mais recente>`; anotar o nome do arquivo `.kmz` (um código longo).
  3. Substituir esse arquivo pelo `.kmz` do nosso app, com o mesmo nome.
  4. Abrir a rota no DJI Fly e voar.
  O app deve facilitar: campo para colar o código, e o download já sai com esse nome. Uma atualização do DJI Fly pode quebrar esse truque — risco aceito e informado.

## Dados da câmera do Mini 5 Pro (para GSD e espaçamento)

Valores iniciais, **a confirmar** com as especificações oficiais e com o EXIF de uma foto real:
- Sensor 1" (≈ 13,2 × 8,8 mm), 50 MP, foto 4:3 (≈ 8192 × 6144 px).
- Equivalente a 24 mm (distância focal real ≈ 8,8 mm).
- Bateria: tempo útil padrão por bateria configurável (sugestão inicial: 20 min de missão por bateria, com margem).

Fórmulas padrão: GSD = (largura do sensor × altura de voo) / (distância focal × largura da imagem em px); espaçamento entre faixas e entre fotos a partir da área coberta no chão e das sobreposições.

## Abordagens consideradas

| Abordagem | Prós | Contras | Decisão |
|---|---|---|---|
| **App web instalável (PWA)** | Custo zero; iPhone + computador; 3D web maduro (Mapbox GL JS) | Offline limitado | **Escolhida** pelo usuário |
| App nativo iOS (Swift) | Melhor offline, integra ao Arquivos | US$ 99/ano para instalar de forma permanente (contra "sem mensalidade"); muito mais trabalho | Descartada |
| Só computador (web ou plugin QGIS) | Mais simples | Sem ajuste em campo | Descartada |

## Decisões de como fazer (chamadas minhas, o usuário delegou o "como")

- **Pilha**: Vite + TypeScript, sem framework pesado (ou um leve, a critério do construtor).
- **Mapa e 3D**: **Mapbox GL JS** (v3) num único mapa que alterna entre vista de cima (planejamento) e 3D inclinado (prévia), com **relevo 3D** (terrain DEM do Mapbox) e **satélite** (estilo satellite/satellite-streets). Rota 3D e drone animado desenhados sobre o relevo (camada própria — ex.: three.js via custom layer —, a critério do construtor). Cotas do terreno para os avisos vêm do próprio Mapbox (queryTerrainElevation / Terrain-RGB).
- **Licença e custo**: escolhido o Mapbox por permitir **uso comercial** na cota grátis (50.000 carregamentos de mapa/mês por conta; depois US$ 5 por 1.000). Cesium ion foi descartado: plano grátis é só não comercial e o comercial custa US$ 149/mês. A conta Mapbox do usuário pode ser compartilhada com outro app dele (AutoBusca) — a cota é somada.
- **Token**: o usuário cria conta grátis no Mapbox e gera um token público (`pk.`), restrito por URL ao domínio do app; colado em Configurações e salvo no aparelho (não fica no código). Orientar a ligar alerta de uso na conta. O app deve carregar o mapa uma vez por sessão (não recriar o mapa ao trocar de tela) para não gastar cota.
- **Geometria**: Turf.js para polígonos, recorte e geração das faixas.
- **KMZ**: JSZip para montar o arquivo.
- **Armazenamento**: IndexedDB no aparelho; exportar/importar missão como `.json`.
- **PWA**: manifest + service worker (ícone na tela inicial, app abre sem barra do Safari, guarda os arquivos do app em cache).

## Decisões tomadas após a revisão (chamadas minhas, marcar para o usuário conferir)

- **Ponto de decolagem**: toda missão tem um marcador "Decolagem" no mapa. Padrão: colocado automaticamente perto do primeiro ponto; o usuário pode arrastar, ou em campo tocar "Usar minha posição (GPS)". Todas as alturas são **relativas à decolagem** (como no DJI Fly). A prévia 3D e os avisos usam a cota do terreno nesse ponto. Se o usuário decolar de outro lugar, o app avisa no guia que as alturas mudam.
- **Missão grande demais**: o app **divide automaticamente** em partes — por bateria (tempo útil configurado) e pelo limite de waypoints do DJI Fly (valor tirado do KMZ modelo / testes). Cada parte vira um `.kmz` separado ("Parte 1 de 3"), com seu próprio campo de código de arquivo no guia de exportação. A prévia 3D mostra as partes em cores diferentes.
- **Recurso que o DJI Fly não aceita no Mini 5 Pro** (câmera inclinada por ponto, mirar num centro, ações): aproximar (ex.: definir direção do drone em cada ponto da órbita) e mostrar aviso; só remover o modo se não houver aproximação razoável. Decidido depois de analisar o KMZ modelo.
- **Sem sinal em campo**: o usuário tem dados móveis (5G visto no celular). v1 garante sem internet apenas: abrir missão salva, ajustar parâmetros, ver números e exportar KMZ. Mapa e 3D sem sinal ficam com o que o navegador já tiver em cache — sem download de área para uso offline na v1.
- **Ordem de construção**: interface, desenho no mapa, cálculos e prévia 3D primeiro; exportação KMZ por último, quando o modelo real chegar. Etapa final obrigatória: teste em campo pelo usuário (carregar no DJI Fly e voar uma missão pequena).

## Dependência antes de começar o código de exportação

Pedir ao usuário **um `.kmz` criado pelo próprio DJI Fly com o Mini 5 Pro** (do caminho `DJI Fly › wayline_mission`). Ele é o modelo do formato exato. Sem ele, a exportação é chute.

## Deixado para o construtor

- Organização de pastas e componentes, estilo visual (seguir modo escuro com acento laranja/âmbar, legível ao sol, botões grandes para dedo).
- Algoritmo exato das faixas (incluindo entrada/saída e curva entre faixas).
- Testes: obrigatórios para cálculo de GSD/espaçamento/nº de fotos/tempo e para a geração do KMZ (comparar com o modelo real do DJI Fly).
