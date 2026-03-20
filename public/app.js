const state = {
  selectedFiles: [],
  extracted: null,
  report: null,
  config: null,
  accessToken: '',
  map: null,
  markerLayer: null,
  drawnItems: null,
  drawControl: null,
  bounds: null,
};

const filesInput = document.getElementById('filesInput');
const folderInput = document.getElementById('folderInput');
const fileList = document.getElementById('fileList');
const uploadStatus = document.getElementById('uploadStatus');
const extractMetrics = document.getElementById('extractMetrics');
const artifactDownloads = document.getElementById('artifactDownloads');
const mapPanel = document.getElementById('mapPanel');
const selectionSummary = document.getElementById('selectionSummary');
const reportPanel = document.getElementById('reportPanel');
const reportMetrics = document.getElementById('reportMetrics');
const reportTableBody = document.getElementById('reportTableBody');
const sheetStatus = document.getElementById('sheetStatus');
const oauthHint = document.getElementById('oauthHint');
const dropzone = document.getElementById('dropzone');
const pickFilesButton = document.getElementById('pickFilesButton');
const pickFolderButton = document.getElementById('pickFolderButton');
const extractButton = document.getElementById('extractButton');
const clearSelectionButton = document.getElementById('clearSelectionButton');
const buildReportButton = document.getElementById('buildReportButton');
const createSheetButton = document.getElementById('createSheetButton');
const downloadReportJsonButton = document.getElementById('downloadReportJsonButton');
const downloadSheetCsvButton = document.getElementById('downloadSheetCsvButton');

pickFilesButton.addEventListener('click', () => filesInput.click());
pickFolderButton.addEventListener('click', () => folderInput.click());
extractButton.addEventListener('click', runExtraction);
clearSelectionButton.addEventListener('click', clearSelection);
buildReportButton.addEventListener('click', buildReport);
createSheetButton.addEventListener('click', createGoogleSheet);
downloadReportJsonButton.addEventListener('click', downloadReportJson);
downloadSheetCsvButton.addEventListener('click', downloadSheetCsv);

filesInput.addEventListener('change', () => mergeFiles([...filesInput.files]));
folderInput.addEventListener('change', () => mergeFiles([...folderInput.files]));

['dragenter', 'dragover'].forEach((eventName) => {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add('drag');
  });
});

['dragleave', 'drop'].forEach((eventName) => {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove('drag');
  });
});

dropzone.addEventListener('drop', (event) => {
  mergeFiles([...event.dataTransfer.files]);
});

bootstrap();

async function bootstrap() {
  try {
    state.config = await fetchJson('/api/config');

    if (state.config.googleOAuthClientId) {
      oauthHint.textContent = 'Google Sheet export is available once you sign in with Google.';
    } else {
      oauthHint.textContent = 'Set GOOGLE_OAUTH_CLIENT_ID to enable Google Sheet creation. Downloads still work without it.';
    }
  } catch (error) {
    state.config = {
      googleOAuthClientId: '',
      googleSheetsScope: '',
    };
    oauthHint.textContent = 'App config could not be loaded. Check that the local server is running.';
    sheetStatus.textContent = normaliseErrorMessage(error, 'Failed to load app configuration.');
    sheetStatus.className = 'status error';
  }

  renderUploadStatus('No files selected yet.');
}

function mergeFiles(nextFiles) {
  const byKey = new Map(state.selectedFiles.map((file) => [relativePathFor(file), file]));

  for (const file of nextFiles) {
    byKey.set(relativePathFor(file), file);
  }

  state.selectedFiles = [...byKey.values()].sort((left, right) =>
    relativePathFor(left).localeCompare(relativePathFor(right)),
  );

  renderSelectedFiles();
}

function relativePathFor(file) {
  return file.webkitRelativePath || file.name;
}

function renderSelectedFiles() {
  fileList.innerHTML = '';

  if (state.selectedFiles.length === 0) {
    renderUploadStatus('No files selected yet.');
    return;
  }

  renderUploadStatus(`${state.selectedFiles.length} file${state.selectedFiles.length === 1 ? '' : 's'} queued.`);

  for (const file of state.selectedFiles.slice(0, 12)) {
    const item = document.createElement('li');
    item.innerHTML = `<span>${escapeHtml(relativePathFor(file))}</span><span>${formatBytes(file.size)}</span>`;
    fileList.appendChild(item);
  }

  if (state.selectedFiles.length > 12) {
    const item = document.createElement('li');
    item.innerHTML = `<span>...and ${state.selectedFiles.length - 12} more</span><span></span>`;
    fileList.appendChild(item);
  }
}

async function runExtraction() {
  if (state.selectedFiles.length === 0) {
    renderUploadStatus('Select a file, folder, or Takeout zip first.', true);
    return;
  }

  resetReport();
  setUploadControlsDisabled(true);

  const stopStatusWatch = startStatusWatch(uploadStatus, [
    { delayMs: 0, message: 'Uploading archive...' },
    { delayMs: 6000, message: 'Upload received. Parsing archive now. Large exports can take a few minutes.' },
    { delayMs: 30000, message: 'Still parsing archive. The page is still working.' },
    { delayMs: 90000, message: 'Still parsing archive after 90 seconds. If this never finishes, check the server logs for an extraction error.' },
  ]);

  try {
    const formData = new FormData();
    for (const file of state.selectedFiles) {
      formData.append('files', file, file.name);
      formData.append('paths', relativePathFor(file));
    }

    const response = await fetchWithTimeout('/api/extract', {
      method: 'POST',
      body: formData,
    }, 20 * 60 * 1000);

    const payload = await readResponsePayload(response);
    if (!response.ok) {
      renderUploadStatus(payload.error || 'Extraction failed.', true);
      return;
    }

    state.extracted = payload;
    state.bounds = null;
    renderUploadStatus(buildExtractionStatusMessage(payload));
    renderExtractMetrics(payload.summary);
    renderArtifactDownloads(payload.artifacts);
    setupMap(payload.places);
  } catch (error) {
    renderUploadStatus(normaliseErrorMessage(error, 'Extraction failed.'), true);
  } finally {
    stopStatusWatch();
    setUploadControlsDisabled(false);
  }
}

function renderExtractMetrics(summary) {
  extractMetrics.innerHTML = '';
  extractMetrics.classList.remove('hidden');

  extractMetrics.appendChild(metricCard('Places', summary.totalPlaces));
  extractMetrics.appendChild(metricCard('Collections', summary.collections.length));
  extractMetrics.appendChild(
    metricCard(
      'Formats',
      summary.sourceFormats.map((item) => item.name).join(', ') || 'none',
    ),
  );
}

function renderArtifactDownloads(artifacts) {
  artifactDownloads.innerHTML = '';
  artifactDownloads.classList.remove('hidden');

  const files = [
    ['places.json', artifacts.json, 'application/json'],
    ['places.csv', artifacts.csv, 'text/csv'],
    ['places.geojson', artifacts.geojson, 'application/geo+json'],
    ['places.md', artifacts.markdown, 'text/markdown'],
  ];

  for (const [name, content, type] of files) {
    const link = document.createElement('a');
    link.className = 'download-link';
    link.textContent = `Download ${name}`;
    link.href = URL.createObjectURL(new Blob([content], { type }));
    link.download = name;
    artifactDownloads.appendChild(link);
  }
}

function setupMap(places) {
  mapPanel.classList.remove('hidden');

  const mappablePlaces = places.filter((place) => Number.isFinite(place.latitude) && Number.isFinite(place.longitude));

  if (!state.map) {
    state.map = L.map('map', {
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(state.map);

    state.markerLayer = L.layerGroup().addTo(state.map);
    state.drawnItems = new L.FeatureGroup().addTo(state.map);

    state.drawControl = new L.Control.Draw({
      draw: {
        marker: false,
        circle: false,
        circlemarker: false,
        polyline: false,
        polygon: false,
        rectangle: true,
      },
      edit: {
        featureGroup: state.drawnItems,
        edit: false,
      },
    });

    state.map.addControl(state.drawControl);

    state.map.on(L.Draw.Event.CREATED, (event) => {
      state.drawnItems.clearLayers();
      state.drawnItems.addLayer(event.layer);
      const bounds = event.layer.getBounds();
      state.bounds = {
        north: bounds.getNorth(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        west: bounds.getWest(),
      };
      updateSelectionSummary();
    });

    state.map.on(L.Draw.Event.DELETED, () => {
      state.bounds = null;
      updateSelectionSummary();
    });
  }

  state.markerLayer.clearLayers();

  const latLngs = [];
  for (const place of mappablePlaces) {
    const marker = L.circleMarker([place.latitude, place.longitude], {
      radius: 5,
      color: '#0f766e',
      weight: 1,
      fillColor: '#df8e5d',
      fillOpacity: 0.9,
    });
    marker.bindPopup(
      `<strong>${escapeHtml(place.name)}</strong><br>${escapeHtml(place.collection)}<br><a href="${place.googleMapsUrl}" target="_blank" rel="noreferrer">Open in Google Maps</a>`,
    );
    marker.addTo(state.markerLayer);
    latLngs.push([place.latitude, place.longitude]);
  }

  if (latLngs.length > 0) {
    state.map.fitBounds(latLngs, { padding: [28, 28] });
  } else {
    state.map.setView([20, 0], 2);
  }

  state.drawnItems.clearLayers();
  updateSelectionSummary();
  setTimeout(() => state.map.invalidateSize(), 0);
}

function updateSelectionSummary() {
  if (!state.extracted) {
    selectionSummary.textContent = '';
    return;
  }

  if (!state.bounds) {
    selectionSummary.textContent = 'No area selected. Building the report will use all extracted places.';
    return;
  }

  const selectedCount = countPlacesInBounds(state.extracted.places, state.bounds);
  selectionSummary.textContent = `${selectedCount} places fall inside the current rectangle.`;
}

function clearSelection() {
  if (!state.drawnItems) {
    return;
  }

  state.drawnItems.clearLayers();
  state.bounds = null;
  updateSelectionSummary();
}

async function buildReport() {
  if (!state.extracted) {
    sheetStatus.textContent = 'Extract an archive first.';
    sheetStatus.className = 'status error';
    return;
  }

  setReportControlsDisabled(true);

  const stopStatusWatch = startStatusWatch(sheetStatus, [
    { delayMs: 0, message: 'Building filtered report and checking place status...' },
    { delayMs: 8000, message: 'Still checking place status. This step may take a little while for larger selections.' },
  ]);

  try {
    const response = await fetchWithTimeout('/api/report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        places: state.extracted.places,
        bounds: state.bounds,
      }),
    }, 10 * 60 * 1000);

    const payload = await readResponsePayload(response);
    if (!response.ok) {
      sheetStatus.textContent = payload.error || 'Failed to build report.';
      sheetStatus.className = 'status error';
      return;
    }

    state.report = payload;
    renderReport(payload);
    sheetStatus.textContent = `Report ready with ${payload.summary.selectedPlaces} places.`;
    sheetStatus.className = 'status';
  } catch (error) {
    sheetStatus.textContent = normaliseErrorMessage(error, 'Failed to build report.');
    sheetStatus.className = 'status error';
  } finally {
    stopStatusWatch();
    setReportControlsDisabled(false);
  }
}

function renderReport(report) {
  reportPanel.classList.remove('hidden');
  reportMetrics.innerHTML = '';
  reportTableBody.innerHTML = '';

  reportMetrics.appendChild(metricCard('Selected', report.summary.selectedPlaces));
  reportMetrics.appendChild(metricCard('Sensitive Notes', report.summary.sensitiveNotes));
  reportMetrics.appendChild(metricCard('Likely Existing', report.summary.likelyExists));
  reportMetrics.appendChild(metricCard('Unknown', report.summary.unknownExists));

  for (const place of report.places.slice(0, 120)) {
    const row = document.createElement('tr');
    if (place.sensitiveNote) {
      row.classList.add('sensitive-note');
    }

    row.innerHTML = `
      <td><a href="${place.googleMapsUrl}" target="_blank" rel="noreferrer">${escapeHtml(place.name)}</a></td>
      <td>${existsBadge(place.stillExistsStatus)}</td>
      <td>${escapeHtml(place.collection)}</td>
      <td>${noteBadge(place)}</td>
      <td>${escapeHtml(place.note || '')}</td>
    `;

    reportTableBody.appendChild(row);
  }
}

async function createGoogleSheet() {
  if (!state.report) {
    sheetStatus.textContent = 'Build the filtered report first.';
    sheetStatus.className = 'status error';
    return;
  }

  if (!state.config.googleOAuthClientId) {
    sheetStatus.textContent = 'Google Sheet export is not configured. Set GOOGLE_OAUTH_CLIENT_ID first.';
    sheetStatus.className = 'status error';
    return;
  }

  try {
    sheetStatus.textContent = 'Requesting Google access...';
    sheetStatus.className = 'status';
    setSheetControlsDisabled(true);

    const accessToken = await requestAccessToken();
    const response = await fetchWithTimeout('/api/google-sheet', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        title: `Saved places report ${new Date().toISOString().slice(0, 10)}`,
        sheetPayload: state.report.sheet,
      }),
    }, 5 * 60 * 1000);

    const payload = await readResponsePayload(response);
    if (!response.ok) {
      throw new Error(payload.error || 'Google Sheet creation failed.');
    }

    sheetStatus.innerHTML = `Google Sheet created. <a href="${payload.spreadsheetUrl}" target="_blank" rel="noreferrer">Open spreadsheet</a>`;
    sheetStatus.className = 'status';
  } catch (error) {
    sheetStatus.textContent = normaliseErrorMessage(error, 'Google Sheet creation failed.');
    sheetStatus.className = 'status error';
  } finally {
    setSheetControlsDisabled(false);
  }
}

async function requestAccessToken() {
  await waitForGoogleIdentity();

  return new Promise((resolve, reject) => {
    const tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: state.config.googleOAuthClientId,
      scope: state.config.googleSheetsScope,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error));
          return;
        }

        state.accessToken = response.access_token;
        resolve(response.access_token);
      },
    });

    tokenClient.requestAccessToken({
      prompt: state.accessToken ? '' : 'consent',
    });
  });
}

function waitForGoogleIdentity() {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();

    const tick = () => {
      if (window.google?.accounts?.oauth2) {
        resolve();
        return;
      }

      if (Date.now() - startedAt > 10000) {
        reject(new Error('Google Identity Services did not load.'));
        return;
      }

      setTimeout(tick, 100);
    };

    tick();
  });
}

function downloadReportJson() {
  if (!state.report) {
    return;
  }

  downloadBlob(
    'filtered-report.json',
    JSON.stringify(state.report, null, 2),
    'application/json',
  );
}

function downloadSheetCsv() {
  if (!state.report) {
    return;
  }

  const rows = [state.report.sheet.headers, ...state.report.sheet.rows.map((row) => row.values)];
  const content = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadBlob('filtered-report.csv', content, 'text/csv');
}

function downloadBlob(name, content, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

function resetReport() {
  state.report = null;
  reportPanel.classList.add('hidden');
  reportMetrics.innerHTML = '';
  reportTableBody.innerHTML = '';
  sheetStatus.textContent = '';
  sheetStatus.className = 'status';
}

function metricCard(label, value) {
  const item = document.createElement('div');
  item.className = 'metric-card';
  item.innerHTML = `<strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(label)}</span>`;
  return item;
}

function renderUploadStatus(message, isError = false) {
  uploadStatus.textContent = message;
  uploadStatus.className = `status${isError ? ' error' : ''}`;
}

function buildExtractionStatusMessage(payload) {
  const warningCount = Array.isArray(payload.warnings) ? payload.warnings.length : 0;

  if (warningCount === 0) {
    return `Extracted ${payload.summary.totalPlaces} places.`;
  }

  const firstWarning = payload.warnings[0];
  return `Extracted ${payload.summary.totalPlaces} places. Skipped ${warningCount} unreadable file${warningCount === 1 ? '' : 's'}. First warning: ${firstWarning.file} (${firstWarning.error}).`;
}

function setUploadControlsDisabled(disabled) {
  pickFilesButton.disabled = disabled;
  pickFolderButton.disabled = disabled;
  extractButton.disabled = disabled;
  filesInput.disabled = disabled;
  folderInput.disabled = disabled;
}

function setReportControlsDisabled(disabled) {
  clearSelectionButton.disabled = disabled;
  buildReportButton.disabled = disabled;
}

function setSheetControlsDisabled(disabled) {
  createSheetButton.disabled = disabled;
  downloadReportJsonButton.disabled = disabled;
  downloadSheetCsvButton.disabled = disabled;
}

function existsBadge(status) {
  if (status === 'likely') {
    return '<span class="badge badge-good">Likely</span>';
  }

  if (status === 'no') {
    return '<span class="badge badge-danger">No</span>';
  }

  return '<span class="badge badge-muted">Unknown</span>';
}

function noteBadge(place) {
  if (place.sensitiveNote) {
    return `<span class="badge badge-danger">${escapeHtml(place.sensitiveNoteReasons.join(', '))}</span>`;
  }

  if (place.note) {
    return '<span class="badge badge-good">Looks okay</span>';
  }

  return '<span class="badge badge-muted">No note</span>';
}

function countPlacesInBounds(places, bounds) {
  return places.filter((place) =>
    Number.isFinite(place.latitude) &&
    Number.isFinite(place.longitude) &&
    place.latitude <= bounds.north &&
    place.latitude >= bounds.south &&
    place.longitude <= bounds.east &&
    place.longitude >= bounds.west,
  ).length;
}

function escapeCsvCell(value) {
  const stringValue = String(value ?? '');
  return `"${stringValue.replaceAll('"', '""')}"`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatBytes(size) {
  if (size < 1024) {
    return `${size} B`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

async function fetchJson(url) {
  const response = await fetchWithTimeout(url, {}, 30000);
  const payload = await readResponsePayload(response);

  if (!response.ok) {
    throw new Error(payload.error || `Request failed with HTTP ${response.status}`);
  }

  return payload;
}

async function readResponsePayload(response) {
  const text = await response.text();

  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function startStatusWatch(element, updates) {
  const timers = [];

  for (const update of updates) {
    timers.push(
      setTimeout(() => {
        element.textContent = update.message;
        element.className = 'status';
      }, update.delayMs),
    );
  }

  return () => {
    for (const timer of timers) {
      clearTimeout(timer);
    }
  };
}

function normaliseErrorMessage(error, fallback) {
  if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
    return 'The request timed out. Large archives can take a while, but this exceeded the current wait limit.';
  }

  if (error instanceof TypeError) {
    return 'The request failed before the server responded. Check that the local server is still running.';
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}
