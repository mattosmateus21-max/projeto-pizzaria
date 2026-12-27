// javascript/entrega-zona.js

// Coordenadas [latitude, longitude] exatas da Zona Entregas - Garanhuns/PE
const POLIGONO_LINHA_ROXA = [
  [-8.858952, -36.512588],
  [-8.861751, -36.509878],
  [-8.859546, -36.497689],
  [-8.858613, -36.489791],
  [-8.856832, -36.485585],
  [-8.857171, -36.480092],
  [-8.864804, -36.477946],
  [-8.867433, -36.476744],
  [-8.867518, -36.473225],
  [-8.863786, -36.469791],
  [-8.861836, -36.468418],
  [-8.856493, -36.469791],
  [-8.85539,  -36.467473],
  [-8.855645, -36.461207],
  [-8.864634, -36.452881],
  [-8.866839, -36.451765],
  [-8.867009, -36.447559],
  [-8.869553, -36.44464],
  [-8.873454, -36.444812],
  [-8.875913, -36.450391],
  [-8.886429, -36.450563],
  [-8.889228, -36.451593],
  [-8.890415, -36.450821],
  [-8.891856, -36.444984],
  [-8.89033,  -36.441636],
  [-8.89016,  -36.439061],
  [-8.8905,   -36.436486],
  [-8.891856, -36.43537],
  [-8.8944,   -36.434511],
  [-8.895842, -36.434941],
  [-8.897284, -36.436056],
  [-8.89881,  -36.436743],
  [-8.899064, -36.443009],
  [-8.898301, -36.462151],
  [-8.890924, -36.463096],
  [-8.900252, -36.468074],
  [-8.893892, -36.477602],
  [-8.897199, -36.483439],
  [-8.901269, -36.477431],
  [-8.904661, -36.467044],
  [-8.912462, -36.469705],
  [-8.916193, -36.475199],
  [-8.918822, -36.479662],
  [-8.915685, -36.488761],
  [-8.914243, -36.495027],
  [-8.912123, -36.500349],
  [-8.918737, -36.503955],
  [-8.916363, -36.506272],
  [-8.906866, -36.503783],
  [-8.901693, -36.50447],
  [-8.900676, -36.507045],
  [-8.898386, -36.513139],
  [-8.895503, -36.515972],
  [-8.891348, -36.512624],
  [-8.889906, -36.510135],
  [-8.884139, -36.510307],
  [-8.877779, -36.509706],
  [-8.873709, -36.508504],
  [-8.871843, -36.511852],
  [-8.867772, -36.511852],
  [-8.859122, -36.512544],
  [-8.858952, -36.512588]
];

const POLIGONO_LINHA_ROSA = [
  [-8.874133, -36.532629],
  [-8.869595, -36.530998],
  [-8.87108,  -36.52456],
  [-8.867009, -36.51958],
  [-8.86226,  -36.519838],
  [-8.85785,  -36.519151],
  [-8.855899, -36.516404],
  [-8.854627, -36.513743],
  [-8.854797, -36.511082],
  [-8.855221, -36.50679],
  [-8.856238, -36.501468],
  [-8.85539,  -36.497005],
  [-8.854118, -36.494601],
  [-8.85327,  -36.493485],
  [-8.852761, -36.490395],
  [-8.84903,  -36.484644],
  [-8.849538, -36.482326],
  [-8.853185, -36.481725],
  [-8.854288, -36.475287],
  [-8.851319, -36.461382],
  [-8.851659, -36.45915],
  [-8.852337, -36.457433],
  [-8.852761, -36.455545],
  [-8.855051, -36.453313],
  [-8.855051, -36.446017],
  [-8.856662, -36.443012],
  [-8.858359, -36.44018],
  [-8.86226,  -36.431081],
  [-8.870401, -36.429106],
  [-8.872013, -36.432626],
  [-8.873794, -36.432197],
  [-8.875829, -36.425244],
  [-8.881171, -36.424471],
  [-8.88185,  -36.444472],
  [-8.885496, -36.448163],
  [-8.887701, -36.44018],
  [-8.887871, -36.433999],
  [-8.893637, -36.430308],
  [-8.896351, -36.429707],
  [-8.898556, -36.426875],
  [-8.900676, -36.4249],
  [-8.902626, -36.428162],
  [-8.905678, -36.431166],
  [-8.908731, -36.433398],
  [-8.906781, -36.443098],
  [-8.906611, -36.462926],
  [-8.912971, -36.461982],
  [-8.920348, -36.469622],
  [-8.920518, -36.47254],
  [-8.920348, -36.485502],
  [-8.918652, -36.495508],
  [-8.921706, -36.50705],
  [-8.916449, -36.514604],
  [-8.898132, -36.527308],
  [-8.875405, -36.532115],
  [-8.874133, -36.532629]
];

const CENTRO_GARANHUNS = [-8.8907, -36.4966];
let enderecoLookupRequestId = 0;

/**
 * Executa a rotina da função pontoNoPoligono, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} lat Dado utilizado pela função.
 * @param {unknown} lng Dado utilizado pela função.
 * @param {unknown} poligono Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
function pontoNoPoligono(lat, lng, poligono) {
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const [latI, lngI] = poligono[i];
    const [latJ, lngJ] = poligono[j];
    const intersecta = ((lngI > lng) !== (lngJ > lng)) &&
      (lat < ((latJ - latI) * (lng - lngI)) / (lngJ - lngI) + latI);
    if (intersecta) dentro = !dentro;
  }
  return dentro;
}

/**
 * Executa a rotina da função calcularTaxaPorCoordenada, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} lat Dado utilizado pela função.
 * @param {unknown} lng Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
export function calcularTaxaPorCoordenada(lat, lng) {
  if (pontoNoPoligono(lat, lng, POLIGONO_LINHA_ROXA)) {
    return { disponivel: true, zona: 'Linha Roxa', taxa: 8.00 };
  }
  if (pontoNoPoligono(lat, lng, POLIGONO_LINHA_ROSA)) {
    return { disponivel: true, zona: 'Linha Rosa', taxa: 15.00 };
  }
  return { disponivel: false, zona: 'Fora da área de entrega', taxa: 0 };
}

// Geocodificação reversa: preenche Rua e Bairro automaticamente ao marcar no mapa
/**
 * Executa a rotina da função preencherEnderecoPeloPonto, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} lat Dado utilizado pela função.
 * @param {unknown} lng Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
async function preencherEnderecoPeloPonto(lat, lng) {
  const requestId = ++enderecoLookupRequestId;
  const ruaInput = document.getElementById('rua');
  const bairroInput = document.getElementById('bairro');
  const statusEndereco = document.getElementById('status-endereco-mapa');

  if (ruaInput) ruaInput.value = '';
  if (bairroInput) bairroInput.value = '';
  if (statusEndereco) {
    statusEndereco.hidden = false;
    statusEndereco.textContent = 'Identificando rua e bairro...';
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=pt-BR`;
    const resposta = await fetch(url);
    if (!resposta.ok) throw new Error(`Falha HTTP ${resposta.status}`);
    const dados = await resposta.json();
    if (requestId !== enderecoLookupRequestId) return;
    const addr = dados.address || {};

    const rua = addr.road || addr.pedestrian || addr.residential || '';
    const bairro = addr.suburb || addr.neighbourhood || addr.city_district || '';

    if (rua && ruaInput && !ruaInput.value.trim()) ruaInput.value = rua;
    if (bairro && bairroInput && !bairroInput.value.trim()) bairroInput.value = bairro;
    if (statusEndereco) {
      statusEndereco.textContent = rua || bairro
        ? 'Endereço atualizado. Confira os campos e complete o que faltar.'
        : 'Não foi possível identificar a rua e o bairro. Preencha os campos manualmente.';
    }
  } catch (error) {
    if (requestId !== enderecoLookupRequestId) return;
    console.warn('Não foi possível identificar o endereço no mapa:', error);
    if (statusEndereco) {
      statusEndereco.textContent = 'Não foi possível identificar o endereço automaticamente. Preencha os campos manualmente.';
    }
  }
}

/**
 * Executa a rotina da função inicializarMapaEntrega, responsável pela parte correspondente ao fluxo da aplicação.
 * @param {unknown} onTaxaCalculada Dado utilizado pela função.
 * @returns {unknown} Resultado produzido pela execução da rotina.
 */
export function inicializarMapaEntrega({ onTaxaCalculada }) {
  const mapContainer = document.getElementById('mapa-entrega-zona');
  const btnGps = document.getElementById('btn-usar-gps');
  const btnBuscar = document.getElementById('btn-buscar-endereco');
  const inputBusca = document.getElementById('busca-endereco-mapa');
  const selectBairro = document.getElementById('select-bairro-zona');
  const statusEl = document.getElementById('status-taxa-zona');
  const statusEndereco = document.getElementById('status-endereco-mapa');

  if (!mapContainer || typeof L === 'undefined') return null;

  const mapa = L.map('mapa-entrega-zona').setView(CENTRO_GARANHUNS, 13);

// Camada 1: Ruas (OpenStreetMap — gratuita, sem API Key)
const camadaRuas = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap',
  maxZoom: 19
});

// Camada 2: Satélite + nomes das ruas e bairros (Esri — gratuita, sem API Key)
const camadaSatelite = L.layerGroup([
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: '&copy; Esri',
    maxZoom: 19
  }),
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19
  }),
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19
  })
]);

// Define qual começa ativa (Ruas) e adiciona o botão de trocar no canto superior direito
camadaRuas.addTo(mapa);
L.control.layers({
  'Mapa (Ruas)': camadaRuas,
  'Satélite + Ruas': camadaSatelite
}).addTo(mapa);

  // Desenha as duas zonas da zona no mapa real
  L.polygon(POLIGONO_LINHA_ROSA, { color: '#d81b60', fillOpacity: 0.08, weight: 2 }).addTo(mapa);
  L.polygon(POLIGONO_LINHA_ROXA, { color: '#6a1b9a', fillOpacity: 0.14, weight: 2 }).addTo(mapa);

  const marcador = L.marker(CENTRO_GARANHUNS, { draggable: true }).addTo(mapa);

  /**
   * Executa a rotina da função atualizarPorPino, responsável pela parte correspondente ao fluxo da aplicação.
   * @param {unknown} lat Dado utilizado pela função.
   * @param {unknown} lng Dado utilizado pela função.
   * @param {unknown} preencherCampos Dado utilizado pela função.
   * @returns {unknown} Resultado produzido pela execução da rotina.
   */
  function atualizarPorPino(lat, lng, preencherCampos = false) {
    const resultado = calcularTaxaPorCoordenada(lat, lng);
    if (selectBairro) selectBairro.value = '';

    if (statusEl) {
      if (resultado.disponivel) {
        statusEl.className = 'small fw-bold text-success mt-2';
        statusEl.textContent = `✓ Área atendida (${resultado.zona}) — Taxa de entrega: R$ ${resultado.taxa.toFixed(2).replace('.', ',')}`;
      } else {
        statusEl.className = 'small fw-bold text-danger mt-2';
        statusEl.textContent = '✕ Localização fora da área de cobertura da zona Entregas em Garanhuns.';
      }
    }

    if (preencherCampos) {
      preencherEnderecoPeloPonto(lat, lng);
    }

    onTaxaCalculada({
      ...resultado,
      lat,
      lng,
      origem: 'mapa'
    });
  }

  /**
   * Executa a rotina da função buscarEnderecoPorTexto, responsável pela parte correspondente ao fluxo da aplicação.
   * @returns {unknown} Resultado produzido pela execução da rotina.
   */
  async function buscarEnderecoPorTexto() {
    const termo = inputBusca?.value.trim() || '';
    if (!termo) return;

    if (btnBuscar) {
      btnBuscar.disabled = true;
      btnBuscar.textContent = 'Buscando...';
    }

    try {
      const consulta = `${termo}, Garanhuns, PE, Brasil`;
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&accept-language=pt-BR&q=${encodeURIComponent(consulta)}`;
      const resposta = await fetch(url);
      const resultados = await resposta.json();

      if (!resultados.length) {
        if (statusEl) {
          statusEl.className = 'small text-warning-emphasis mt-2';
          statusEl.textContent = 'Endereço não encontrado. Tente incluir o nome do bairro ou arraste o pino manualmente no mapa.';
        }
        return;
      }

      const lat = Number(resultados[0].lat);
      const lng = Number(resultados[0].lon);
      mapa.setView([lat, lng], 16);
      marcador.setLatLng([lat, lng]);
      atualizarPorPino(lat, lng, true);
    } catch (e) {
      if (statusEl) {
        statusEl.className = 'small text-warning-emphasis mt-2';
        statusEl.textContent = 'Não foi possível buscar agora. Toque na sua rua no mapa ou selecione o bairro abaixo.';
      }
    } finally {
      if (btnBuscar) {
        btnBuscar.disabled = false;
        btnBuscar.textContent = 'Buscar no mapa';
      }
    }
  }

  // Eventos de busca por texto
  btnBuscar?.addEventListener('click', buscarEnderecoPorTexto);
  inputBusca?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      buscarEnderecoPorTexto();
    }
  });

  // Evento ao arrastar o pino
  marcador.on('dragend', () => {
    const pos = marcador.getLatLng();
    atualizarPorPino(pos.lat, pos.lng, true);
  });

  // Evento ao clicar em qualquer rua do mapa
  mapa.on('click', (e) => {
    marcador.setLatLng(e.latlng);
    atualizarPorPino(e.latlng.lat, e.latlng.lng, true);
  });

  // Botão GPS
  btnGps?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      if (statusEl) statusEl.textContent = 'Seu navegador não suporta GPS. Busque sua rua ou arraste o pino no mapa.';
      return;
    }
    btnGps.disabled = true;
    btnGps.textContent = 'Localizando...';

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        mapa.setView([latitude, longitude], 16);
        marcador.setLatLng([latitude, longitude]);
        atualizarPorPino(latitude, longitude, true);
        btnGps.disabled = false;
        btnGps.textContent = '📍 Usar minha localização atual';
      },
      () => {
        if (statusEl) {
          statusEl.className = 'small text-warning-emphasis mt-2';
          statusEl.textContent = 'Não foi possível acessar o GPS. Busque sua rua, toque no mapa ou selecione o bairro abaixo.';
        }
        btnGps.disabled = false;
        btnGps.textContent = '📍 Usar minha localização atual';
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  // Fallback manual por bairro
  selectBairro?.addEventListener('change', () => {
    const opcao = selectBairro.selectedOptions[0];
    if (!opcao || !opcao.value) return;
    enderecoLookupRequestId += 1;
    if (statusEndereco) {
      statusEndereco.hidden = false;
      statusEndereco.textContent = 'Bairro selecionado. Confira e preencha o endereço de entrega.';
    }

    const taxa = Number(opcao.dataset.taxa);
    const zona = opcao.dataset.zona;
    if (statusEl) {
      statusEl.className = 'small fw-bold text-success mt-2';
      statusEl.textContent = `✓ Bairro selecionado (${zona}) — Taxa de entrega: R$ ${taxa.toFixed(2).replace('.', ',')}`;
    }

    onTaxaCalculada({
      disponivel: true,
      zona,
      taxa,
      bairro: opcao.value,
      origem: 'bairro'
    });
  });

  // Calcula inicialmente no centro sem sobrescrever os campos digitados
  atualizarPorPino(CENTRO_GARANHUNS[0], CENTRO_GARANHUNS[1], false);

  return {
    invalidarTamanho: () => mapa.invalidateSize()
  };
}