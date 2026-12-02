import PizZip from 'pizzip';
import defaultConfig from '../data/defaultConfig.json';
import { DEFAULT_TEMPLATE_BASE64 } from '../data/defaultTemplateBase64';

const GOOGLE_SCRIPT_URL =
  import.meta.env.VITE_GOOGLE_SCRIPT_URL ||
  'https://script.google.com/macros/s/AKfycbxTS5LwaTwAcvUNRFFBYIJOk4p-Vh9GHVe09cTgHbBFynRkB-LKR8pP-f8gTzqpv93W/exec';

export interface AppConfig {
  documentTypes: any[];
  companyWorkplaces: any[];
  hsecProfessionals: any[];
  variableMappings?: any[];
}

export interface SolicitudRecord {
  id?: string;
  created_at?: string;
  rut: string;
  nombre_completo: string;
  empresa: string;
  faena: string;
  comuna: string;
  cargo_desempeno: string;
  motivo_solicitud: string;
  datos_formulario: Record<string, any>;
}

async function apiGet<T = any>(action: string): Promise<T> {
  const url = `${GOOGLE_SCRIPT_URL}?action=${encodeURIComponent(action)}`;
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'follow'
  });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} al consultar Google Sheets`);
  }
  return res.json();
}

async function apiPost<T = any>(payload: Record<string, any>): Promise<T> {
  const res = await fetch(GOOGLE_SCRIPT_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} al guardar en Google Sheets`);
  }
  return res.json();
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const byteCharacters = atob(base64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  return new Uint8Array(byteNumbers);
}

function encodeUint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    chunks.push(String.fromCharCode.apply(null, Array.from(slice)));
  }
  return btoa(chunks.join(''));
}

/**
 * 1. Cargar Configuración Global directamente desde Google Sheets
 */
export async function getRemoteConfig(): Promise<{ config: AppConfig; source: 'google' | 'local' }> {
  try {
    const data = await apiGet<{ success: boolean; config?: AppConfig | null }>('getConfig');
    if (data?.success && data.config) {
      return { config: data.config, source: 'google' };
    }
  } catch (err) {
    console.warn('[DataService] Error consultando config en Google Sheets:', err);
  }

  return { config: defaultConfig as unknown as AppConfig, source: 'local' };
}

/**
 * 2. Guardar Configuración Global directamente en Google Sheets
 */
export async function saveRemoteConfig(newConfig: AppConfig): Promise<{ success: boolean; error?: string }> {
  try {
    const data = await apiPost<{ success: boolean; error?: string }>({
      action: 'saveConfig',
      config: newConfig
    });

    if (!data?.success) {
      return { success: false, error: data?.error || 'Error al guardar configuración en Google Sheets.' };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Error de conexión con Google Sheets.' };
  }
}

/**
 * 3. Obtener Plantilla Activa (.docm / .docx) desde Google Drive
 */
export async function getActiveTemplate(): Promise<{ filename: string; binary: Uint8Array }> {
  try {
    const data = await apiGet<{ success: boolean; filename?: string; archivo_base64?: string | null }>('getTemplate');

    if (data?.success && data.archivo_base64) {
      return {
        filename: data.filename || 'Documentos_Plantilla.docm',
        binary: decodeBase64ToUint8Array(data.archivo_base64)
      };
    }
  } catch (err) {
    console.warn('[DataService] Error obteniendo plantilla desde Google Drive, usando respaldo local:', err);
  }

  // Respaldo local integrado
  return {
    filename: 'Documentos_Plantilla.docm',
    binary: decodeBase64ToUint8Array(DEFAULT_TEMPLATE_BASE64)
  };
}

/**
 * 4. Subir Nueva Plantilla (.docm / .docx) directamente a Google Drive
 */
export async function uploadActiveTemplate(file: File): Promise<{ success: boolean; filename: string; error?: string }> {
  try {
    const arrayBuffer = await file.arrayBuffer();

    // Limpiar cualquier vinculación previa de mailMerge para evitar alertas de SQL en Word
    let cleanBytes: Uint8Array;
    try {
      const zip = new PizZip(arrayBuffer);
      const settingsFile = zip.file('word/settings.xml');
      if (settingsFile) {
        let settingsXml = settingsFile.asText();
        settingsXml = settingsXml.replace(/<w:mailMerge[\s\S]*?<\/w:mailMerge>/gi, '');
        zip.file('word/settings.xml', settingsXml);
      }
      const relsFile = zip.file('word/_rels/settings.xml.rels');
      if (relsFile) {
        let relsXml = relsFile.asText();
        relsXml = relsXml.replace(/<Relationship[^>]*?mailMergeSource[^>]*?\/>/gi, '');
        zip.file('word/_rels/settings.xml.rels', relsXml);
      }
      cleanBytes = zip.generate({ type: 'uint8array' });
    } catch {
      cleanBytes = new Uint8Array(arrayBuffer);
    }

    const base64 = encodeUint8ArrayToBase64(cleanBytes);

    const data = await apiPost<{ success: boolean; filename?: string; error?: string }>({
      action: 'uploadTemplate',
      filename: 'Documentos_Plantilla.docm',
      archivo_base64: base64
    });

    if (!data?.success) {
      return { success: false, filename: file.name, error: data?.error || 'Error al guardar plantilla en Google Drive.' };
    }
    return { success: true, filename: data.filename || 'Documentos_Plantilla.docm' };
  } catch (err: any) {
    return { success: false, filename: file.name, error: err.message || 'Error al guardar plantilla en Google Drive.' };
  }
}

/**
 * 5. Guardar Registro de Solicitud en Google Sheets
 */
export async function saveSolicitudRecord(record: {
  rut: string;
  nombre_completo: string;
  empresa: string;
  faena: string;
  comuna: string;
  cargo_desempeno: string;
  motivo_solicitud: string;
  datos_formulario: Record<string, any>;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  try {
    const data = await apiPost<{ success: boolean; id?: string; error?: string }>({
      action: 'saveSolicitud',
      record
    });

    if (!data?.success) {
      console.error('[DataService] Error al guardar en Google Sheets:', data?.error);
      return { success: false, error: data?.error || 'Error al guardar en Google Sheets.' };
    }

    return { success: true, id: data.id };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * 6. Consultar Todos los Registros de Solicitudes desde Google Sheets
 */
export async function getSolicitudesRecords(): Promise<{ success: boolean; data: SolicitudRecord[]; source: 'google' | 'local' }> {
  try {
    const res = await apiGet<{ success: boolean; data?: SolicitudRecord[]; error?: string }>('getSolicitudes');

    if (res?.success && Array.isArray(res.data)) {
      return { success: true, data: res.data, source: 'google' };
    }
    console.warn('[DataService] Error listando solicitudes de Google Sheets:', res?.error);
  } catch (err) {
    console.error('[DataService] Error de conexión con Google Sheets:', err);
  }

  return { success: true, data: [], source: 'local' };
}

/**
 * 7. Eliminar Registro de Solicitud en Google Sheets
 */
export async function deleteSolicitudRecord(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const data = await apiPost<{ success: boolean; error?: string }>({
      action: 'deleteSolicitud',
      id
    });

    if (!data?.success) {
      console.error('[DataService] Error al eliminar registro en Google Sheets:', data?.error);
      return { success: false, error: data?.error || 'Error al eliminar registro.' };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * 8. Guardar copia del documento Word (.docm) generado en la carpeta de Google Drive
 */
export async function saveGeneratedDocument(
  blob: Blob,
  filename: string
): Promise<{ success: boolean; fileId?: string; fileUrl?: string; error?: string }> {
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const base64 = encodeUint8ArrayToBase64(new Uint8Array(arrayBuffer));

    const data = await apiPost<{ success: boolean; fileId?: string; fileUrl?: string; error?: string }>({
      action: 'saveGeneratedDocument',
      filename,
      archivo_base64: base64
    });

    if (!data?.success) {
      console.error('[DataService] Error al guardar copia .docm en Google Drive:', data?.error);
      return { success: false, error: data?.error || 'Error al guardar copia en Google Drive.' };
    }

    return { success: true, fileId: data.fileId, fileUrl: data.fileUrl };
  } catch (err: any) {
    return { success: false, error: err.message || 'Error de conexión con Google Drive.' };
  }
}
