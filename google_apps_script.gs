const SHEET_SOLICITUDES = 'Solicitudes';
const SHEET_CONFIG = 'Configuracion';
const SHEET_EMPRESAS = 'Empresas_Faenas';
const SHEET_HSEC = 'Profesionales_HSEC';
const SHEET_VARIABLES = 'Mapeo_Variables';
const SHEET_TIPOS_DOC = 'Tipos_Documento';

// Carpeta de Google Drive donde se guarda una copia de cada documento .docm generado
const GENERATED_DOCS_FOLDER_ID = '1UoSrDJa2kln-cVm_t4NFosW57w0lAQJK';

const HEADERS_SOLICITUDES = [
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
];

const HEADERS_EMPRESAS = ['id', 'empresa', 'rut_empresa', 'faena', 'comuna', 'area_trabajo'];
const HEADERS_HSEC = ['id', 'nombre', 'rut', 'sns', 'resolucion'];
const HEADERS_VARIABLES = ['id', 'descripcion', 'campo_formulario', 'variable_word'];
const HEADERS_TIPOS_DOC = [
  'id',
  'nombre',
  'plantilla',
  'tituloCartola',
  'solicitaInscribirseComo',
  'af',
  'categoria',
  'inscritoRegNacComo',
  'conElN',
  'observacion',
  'titulo1',
  'titulo2',
  'titulo3',
  'desempenarseComo'
];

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

function writeTableSheet(name, headers, rows) {
  const sheet = getOrCreateSheet(name, headers);
  sheet.clearContents();
  sheet.getRange(1, 1, 1, headers.length).setNumberFormat('@').setValues([headers]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  if (rows && rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setNumberFormat('@').setValues(rows);
  }
}

function getSolicitudesSheet() {
  return getOrCreateSheet(SHEET_SOLICITUDES, HEADERS_SOLICITUDES);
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

function deleteConfigValue(key) {
  const sheet = getConfigSheet();
  const data = sheet.getDataRange().getDisplayValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if (data[i][0] === key) {
      sheet.deleteRow(i + 1);
    }
  }
}

function getParentFolder() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const file = DriveApp.getFileById(ss.getId());
  const parents = file.getParents();
  return parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
}

function readSheetRows(name, colCount) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() <= 1) {
    return null;
  }
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, colCount).getDisplayValues();
  return values.filter(row => row.some(cell => String(cell).trim() !== ''));
}

function readConfigFromSheets() {
  const empRows = readSheetRows(SHEET_EMPRESAS, HEADERS_EMPRESAS.length);
  const hsecRows = readSheetRows(SHEET_HSEC, HEADERS_HSEC.length);
  const varRows = readSheetRows(SHEET_VARIABLES, HEADERS_VARIABLES.length);
  const docRows = readSheetRows(SHEET_TIPOS_DOC, HEADERS_TIPOS_DOC.length);

  // Si aún no existen las hojas separadas, usar respaldo de Configuracion (global_config) si existe
  if (!empRows && !hsecRows && !varRows && !docRows) {
    const raw = getConfigValue('global_config');
    return raw ? JSON.parse(raw) : null;
  }

  const companyWorkplaces = (empRows || []).map((row, i) => ({
    id: row[0] || ('cw-' + (i + 1)),
    companyName: row[1] || '',
    companyRut: row[2] || '',
    workplaceName: row[3] || '',
    comuna: row[4] || '',
    workArea: row[5] || 'MINA'
  }));

  const hsecProfessionals = (hsecRows || []).map((row, i) => ({
    id: row[0] || ('hsec-' + (i + 1)),
    name: row[1] || '',
    rut: row[2] || '',
    sns: row[3] || '',
    resolution: row[4] || ''
  }));

  const variableMappings = (varRows || []).map((row, i) => ({
    id: row[0] || ('vm-' + (i + 1)),
    description: row[1] || '',
    formField: row[2] || '',
    wordPlaceholder: row[3] || ''
  }));

  const documentTypes = (docRows || []).map((row, i) => ({
    id: row[0] || ('doc-' + (i + 1)),
    name: row[1] || '',
    templateFilename: row[2] || 'Documentos_Plantilla.docm',
    config: {
      tituloCartola: row[3] || '',
      solicitaInscribirseComo: row[4] || '',
      af: row[5] || '',
      categoria: row[6] || '',
      inscritoRegNacComo: row[7] || '',
      conElN: row[8] || '',
      observacion: row[9] || '',
      titulo1: row[10] || '',
      titulo2: row[11] || '',
      titulo3: row[12] || '',
      desempenarseComo: row[13] || ''
    }
  }));

  return {
    documentTypes: documentTypes,
    companyWorkplaces: companyWorkplaces,
    hsecProfessionals: hsecProfessionals,
    variableMappings: variableMappings
  };
}

function saveConfigToSheets(config) {
  const empRows = (config.companyWorkplaces || []).map((cw, i) => [
    cw.id || ('cw-' + (i + 1)),
    cw.companyName || '',
    cw.companyRut || '',
    cw.workplaceName || '',
    cw.comuna || '',
    cw.workArea || 'MINA'
  ]);
  writeTableSheet(SHEET_EMPRESAS, HEADERS_EMPRESAS, empRows);

  const hsecRows = (config.hsecProfessionals || []).map((h, i) => [
    h.id || ('hsec-' + (i + 1)),
    h.name || '',
    h.rut || '',
    h.sns || '',
    h.resolution || ''
  ]);
  writeTableSheet(SHEET_HSEC, HEADERS_HSEC, hsecRows);

  const varRows = (config.variableMappings || []).map((v, i) => [
    v.id || ('vm-' + (i + 1)),
    v.description || '',
    v.formField || '',
    v.wordPlaceholder || ''
  ]);
  writeTableSheet(SHEET_VARIABLES, HEADERS_VARIABLES, varRows);

  const docRows = (config.documentTypes || []).map((d, i) => {
    const c = d.config || {};
    return [
      d.id || ('doc-' + (i + 1)),
      d.name || '',
      d.templateFilename || 'Documentos_Plantilla.docm',
      c.tituloCartola || '',
      c.solicitaInscribirseComo || '',
      c.af || '',
      c.categoria || '',
      c.inscritoRegNacComo || '',
      c.conElN || '',
      c.observacion || '',
      c.titulo1 || '',
      c.titulo2 || '',
      c.titulo3 || '',
      c.desempenarseComo || ''
    ];
  });
  writeTableSheet(SHEET_TIPOS_DOC, HEADERS_TIPOS_DOC, docRows);

  // Limpiar el JSON monolítico antiguo de Configuracion (ya vive en sus 4 hojas)
  deleteConfigValue('global_config');
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'ping';

    if (action === 'ping') {
      return jsonResponse({ success: true, message: 'API Solicitud Licencia (Google Sheets/Drive v2) activa' });
    }

    if (action === 'getConfig') {
      const config = readConfigFromSheets();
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
      saveConfigToSheets(body.config || {});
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

    if (action === 'saveGeneratedDocument') {
      const filename = body.filename || 'Solicitud_Licencia.docm';
      const base64 = body.archivo_base64;
      if (!base64) {
        return jsonResponse({ success: false, error: 'Archivo vacío' });
      }

      let folder;
      try {
        folder = DriveApp.getFolderById(GENERATED_DOCS_FOLDER_ID);
      } catch (folderErr) {
        folder = getParentFolder();
      }

      const bytes = Utilities.base64Decode(base64);
      const blob = Utilities.newBlob(
        bytes,
        'application/vnd.ms-word.document.macroEnabled.12',
        filename
      );
      const createdFile = folder.createFile(blob);

      return jsonResponse({
        success: true,
        filename: filename,
        fileId: createdFile.getId(),
        fileUrl: createdFile.getUrl()
      });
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
