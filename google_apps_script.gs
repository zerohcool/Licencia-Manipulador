const SHEET_SOLICITUDES = 'Solicitudes';
const SHEET_CONFIG = 'Configuracion';

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length > 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  }
  return sheet;
}

function getSolicitudesSheet() {
  return getOrCreateSheet(SHEET_SOLICITUDES, [
    'id',
    'created_at',
    'rut',
    'nombre_completo',
    'empresa',
    'faena',
    'comuna',
    'cargo_desempeno',
    'motivo_solicitud',
    'datos_formulario'
  ]);
}

function getConfigSheet() {
  return getOrCreateSheet(SHEET_CONFIG, ['clave', 'valor', 'updated_at']);
}

function getConfigValue(key) {
  const sheet = getConfigSheet();
  const data = sheet.getDataRange().getDisplayValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === key) {
      return data[i][1];
    }
  }
  return null;
}

function setConfigValue(key, value) {
  const sheet = getConfigSheet();
  const data = sheet.getDataRange().getDisplayValues();
  const now = new Date().toISOString();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === key) {
      sheet.getRange(i + 1, 1, 1, 3).setNumberFormat('@').setValues([[key, String(value), now]]);
      return;
    }
  }
  const nextRow = sheet.getLastRow() + 1;
  sheet.getRange(nextRow, 1, 1, 3).setNumberFormat('@').setValues([[key, String(value), now]]);
}

function getParentFolder() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const file = DriveApp.getFileById(ss.getId());
  const parents = file.getParents();
  return parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'ping';

    if (action === 'ping') {
      return jsonResponse({ success: true, message: 'API Solicitud Licencia (Google Sheets/Drive) activa' });
    }

    if (action === 'getConfig') {
      const raw = getConfigValue('global_config');
      const config = raw ? JSON.parse(raw) : null;
      return jsonResponse({ success: true, config: config });
    }

    if (action === 'getTemplate') {
      const raw = getConfigValue('active_template');
      if (!raw) {
        return jsonResponse({ success: true, filename: null, archivo_base64: null });
      }
      const meta = JSON.parse(raw);
      const file = DriveApp.getFileById(meta.fileId);
      const bytes = file.getBlob().getBytes();
      const base64 = Utilities.base64Encode(bytes);
      return jsonResponse({
        success: true,
        filename: meta.filename || 'Documentos_Plantilla.docm',
        archivo_base64: base64
      });
    }

    if (action === 'getSolicitudes') {
      const sheet = getSolicitudesSheet();
      const lastRow = sheet.getLastRow();
      if (lastRow <= 1) {
        return jsonResponse({ success: true, data: [] });
      }
      const values = sheet.getRange(2, 1, lastRow - 1, 10).getDisplayValues();
      const records = values
        .filter(row => row[0] || row[2] || row[3])
        .map(row => {
          let datos = {};
          try {
            datos = row[9] ? JSON.parse(row[9]) : {};
          } catch (err) {
            datos = {};
          }
          return {
            id: row[0],
            created_at: row[1],
            rut: row[2],
            nombre_completo: row[3],
            empresa: row[4],
            faena: row[5],
            comuna: row[6],
            cargo_desempeno: row[7],
            motivo_solicitud: row[8],
            datos_formulario: datos
          };
        })
        .reverse();

      return jsonResponse({ success: true, data: records });
    }

    return jsonResponse({ success: false, error: 'Acción GET no reconocida: ' + action });
  } catch (err) {
    return jsonResponse({ success: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const body = JSON.parse(e.postData.contents || '{}');
    const action = body.action;

    if (action === 'saveConfig') {
      setConfigValue('global_config', JSON.stringify(body.config));
      return jsonResponse({ success: true });
    }

    if (action === 'uploadTemplate') {
      const filename = body.filename || 'Documentos_Plantilla.docm';
      const base64 = body.archivo_base64;
      if (!base64) {
        return jsonResponse({ success: false, error: 'Archivo vacío' });
      }

      const prevRaw = getConfigValue('active_template');
      if (prevRaw) {
        try {
          const prevMeta = JSON.parse(prevRaw);
          if (prevMeta.fileId) {
            DriveApp.getFileById(prevMeta.fileId).setTrashed(true);
          }
        } catch (ignore) {}
      }

      const folder = getParentFolder();
      const bytes = Utilities.base64Decode(base64);
      const blob = Utilities.newBlob(
        bytes,
        'application/vnd.ms-word.document.macroEnabled.12',
        filename
      );
      const createdFile = folder.createFile(blob);

      setConfigValue('active_template', JSON.stringify({
        fileId: createdFile.getId(),
        filename: filename
      }));

      return jsonResponse({ success: true, filename: filename, fileId: createdFile.getId() });
    }

    if (action === 'saveSolicitud') {
      const rec = body.record || {};
      const sheet = getSolicitudesSheet();
      const id = rec.id || Utilities.getUuid();
      const createdAt = rec.created_at || new Date().toISOString();

      const row = [
        id,
        createdAt,
        rec.rut || '',
        rec.nombre_completo || '',
        rec.empresa || '',
        rec.faena || '',
        rec.comuna || '',
        rec.cargo_desempeno || '',
        rec.motivo_solicitud || '',
        JSON.stringify(rec.datos_formulario || {})
      ];

      const nextRow = sheet.getLastRow() + 1;
      sheet.getRange(nextRow, 1, 1, row.length).setNumberFormat('@').setValues([row]);
      return jsonResponse({ success: true, id: id });
    }

    if (action === 'deleteSolicitud') {
      const id = String(body.id || '');
      if (!id) {
        return jsonResponse({ success: false, error: 'ID requerido' });
      }
      const sheet = getSolicitudesSheet();
      const lastRow = sheet.getLastRow();
      if (lastRow <= 1) {
        return jsonResponse({ success: false, error: 'No hay registros' });
      }
      const ids = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === id) {
          sheet.deleteRow(i + 2);
          return jsonResponse({ success: true });
        }
      }
      return jsonResponse({ success: false, error: 'Registro no encontrado' });
    }

    return jsonResponse({ success: false, error: 'Acción POST no reconocida: ' + action });
  } catch (err) {
    return jsonResponse({ success: false, error: err.message || String(err) });
  } finally {
    lock.releaseLock();
  }
}
