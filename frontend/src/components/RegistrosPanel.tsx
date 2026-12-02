import React, { useState, useEffect, useRef } from 'react';
import {
  getSolicitudesRecords,
  deleteSolicitudRecord,
  getActiveTemplate,
  getRemoteConfig,
  type AppConfig
} from '../services/dataService';
import {
  buildMergeData,
  fillMergeFieldsInBrowser,
  buildSolicitudFilename
} from '../utils/docxProcessor';
import { formatDateToDDMMYYYY } from '../utils/validation';

export interface SolicitudRegistro {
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

interface RegistrosPanelProps {
  config?: AppConfig | null;
  onLoadRegistro: (datos: Record<string, any>, nombre: string, rut: string, motivo?: string) => void;
  onBackToForm: () => void;
}

export const RegistrosPanel: React.FC<RegistrosPanelProps> = ({
  config,
  onLoadRegistro,
  onBackToForm
}) => {
  const [registros, setRegistros] = useState<SolicitudRegistro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<'google' | 'local'>('google');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRegistro, setSelectedRegistro] = useState<SolicitudRegistro | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const cachedTemplateRef = useRef<Uint8Array | null>(null);
  const cachedConfigRef = useRef<AppConfig | null>(config || null);

  useEffect(() => {
    if (config) {
      cachedConfigRef.current = config;
    }
  }, [config]);

  useEffect(() => {
    fetchRegistros();
  }, []);

  const fetchRegistros = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getSolicitudesRecords();
      if (res.success) {
        setRegistros(res.data);
        setSource(res.source);
      } else {
        setError('No se pudieron cargar los registros de Google Sheets.');
      }
    } catch (err: any) {
      console.error(err);
      setError('Error al conectar con Google Sheets.');
    } finally {
      setLoading(false);
    }
  };

  const filteredRegistros = registros.filter(r => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return true;
    return (
      (r.rut && r.rut.toLowerCase().includes(q)) ||
      (r.nombre_completo && r.nombre_completo.toLowerCase().includes(q)) ||
      (r.motivo_solicitud && r.motivo_solicitud.toLowerCase().includes(q)) ||
      (r.empresa && r.empresa.toLowerCase().includes(q)) ||
      (r.faena && r.faena.toLowerCase().includes(q)) ||
      (r.cargo_desempeno && r.cargo_desempeno.toLowerCase().includes(q))
    );
  });

  const formatDate = (isoString?: string) => {
    if (!isoString) return '-';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('es-CL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return isoString;
    }
  };

  const getLicenseBadgeStyle = (motivo?: string): React.CSSProperties => {
    const m = (motivo || '').toLowerCase();
    if (m.includes('programador') || m.includes('calculista')) {
      return {
        backgroundColor: 'hsl(262, 80%, 94%)',
        color: 'hsl(262, 70%, 35%)',
        border: '1px solid hsl(262, 70%, 80%)'
      };
    }
    if (m.includes('químic') || m.includes('quimic')) {
      return {
        backgroundColor: 'hsl(35, 95%, 92%)',
        color: 'hsl(30, 85%, 28%)',
        border: '1px solid hsl(35, 85%, 75%)'
      };
    }
    return {
      backgroundColor: 'hsl(214, 90%, 94%)',
      color: 'hsl(214, 75%, 30%)',
      border: '1px solid hsl(214, 80%, 78%)'
    };
  };

  const handleDownloadDocm = async (reg: SolicitudRegistro) => {
    const rowKey = reg.id || reg.rut;
    setDownloadingId(rowKey);
    try {
      let activeConfig = cachedConfigRef.current;
      if (!activeConfig) {
        const cfgRes = await getRemoteConfig();
        activeConfig = cfgRes.config;
        cachedConfigRef.current = activeConfig;
      }

      if (!cachedTemplateRef.current) {
        const tpl = await getActiveTemplate();
        cachedTemplateRef.current = tpl.binary;
      }

      const datos: Record<string, any> = { ...(reg.datos_formulario || {}) };

      // Resolver tipo de documento por ID o por nombre (motivo_solicitud)
      let matchedDocType = activeConfig.documentTypes?.find(
        (d: any) => d.id === datos.documentTypeId
      );
      if (!matchedDocType && reg.motivo_solicitud) {
        const target = reg.motivo_solicitud.trim().toLowerCase();
        matchedDocType = activeConfig.documentTypes?.find(
          (d: any) => (d.name || '').trim().toLowerCase() === target
        );
      }
      if (matchedDocType) {
        datos.documentTypeId = matchedDocType.id;
      }

      // Normalizar teléfono por si es un registro antiguo con prefijo duplicado
      if (datos.Fono_) {
        const digits = String(datos.Fono_).replace(/[^0-9]/g, '');
        if (digits.length >= 8) {
          const last8 = digits.slice(-8);
          datos.Fono_ = `+56 9 ${last8.slice(0, 4)} ${last8.slice(4)}`;
        }
      }

      // Asegurar campos clave desde las columnas si faltaran en datos_formulario
      datos.Nombre_Completo = datos.Nombre_Completo || reg.nombre_completo || '';
      datos.Rut_ = datos.Rut_ || reg.rut || '';
      datos.Cargo = datos.Cargo || reg.cargo_desempeno || '';
      datos.Comuna = datos.Comuna || reg.comuna || '';
      if (!datos.Fecha_Actual) {
        datos.Fecha_Actual = reg.created_at
          ? formatDateToDDMMYYYY(new Date(reg.created_at))
          : formatDateToDDMMYYYY(new Date());
      }

      const mergeData = buildMergeData(datos, activeConfig);
      const generatedBlob = fillMergeFieldsInBrowser(cachedTemplateRef.current, mergeData);

      const tipoDocumento =
        reg.motivo_solicitud || matchedDocType?.name || 'Solicitud de Licencia';
      const filename = buildSolicitudFilename(
        datos.Nombre_Completo,
        datos.Fecha_Actual,
        tipoDocumento
      );

      const url = URL.createObjectURL(generatedBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      console.error('Error al generar .docm desde historial:', err);
      alert('No se pudo generar el archivo Word (.docm): ' + (err?.message || 'Error desconocido'));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (reg: SolicitudRegistro) => {
    if (!reg.id) return;
    const confirmDelete = window.confirm(
      `¿Estás seguro de que deseas eliminar este registro de ${reg.nombre_completo} (RUT: ${reg.rut})?\n\nEsta acción no se puede deshacer.`
    );
    if (!confirmDelete) return;

    setDeletingId(reg.id);
    try {
      const res = await deleteSolicitudRecord(reg.id);
      if (res.success) {
        setRegistros(prev => prev.filter(r => r.id !== reg.id));
        if (selectedRegistro?.id === reg.id) {
          setSelectedRegistro(null);
        }
      } else {
        alert(res.error || 'Error al eliminar el registro.');
      }
    } catch {
      alert('Error de conexión al intentar eliminar el registro.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="wizard-card" style={{ padding: '2rem' }}>
      <div className="panel-header-flex" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
            Historial de Solicitudes Registradas
          </h2>
          <p style={{ margin: '0.3rem 0 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            Descarga directamente el documento Word (.docm) o carga un registro previo en el formulario asistente.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{
            fontSize: '0.8rem',
            padding: '0.3rem 0.75rem',
            borderRadius: '20px',
            fontWeight: 600,
            backgroundColor: source === 'google' ? 'hsl(142, 70%, 93%)' : 'hsl(45, 95%, 93%)',
            color: source === 'google' ? 'hsl(142, 70%, 25%)' : 'hsl(45, 90%, 25%)',
            border: `1px solid ${source === 'google' ? 'hsl(142, 70%, 75%)' : 'hsl(45, 90%, 75%)'}`
          }}>
            {source === 'google' ? '📊 Google Sheets / Drive' : '💾 Almacenamiento Local'}
          </span>
          <button 
            type="button" 
            className="btn btn-secondary" 
            onClick={fetchRegistros} 
            title="Recargar registros"
            style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
          >
            ↻ Actualizar
          </button>
          <button 
            type="button" 
            className="btn btn-primary" 
            onClick={onBackToForm}
            style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
          >
            Ir al Formulario
          </button>
        </div>
      </div>

      {/* Barra de búsqueda */}
      <div style={{ marginBottom: '1.5rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <input
          type="text"
          placeholder="Buscar por RUT, Nombre, Tipo de Licencia, Empresa o Faena..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{ maxWidth: '460px', flex: '1 1 240px' }}
        />
        {searchTerm && (
          <button 
            type="button" 
            className="btn btn-secondary" 
            onClick={() => setSearchTerm('')}
            style={{ padding: '0.45rem 0.9rem', flexShrink: 0 }}
          >
            Limpiar filtro
          </button>
        )}
      </div>

      {/* Tabla de registros */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '3rem' }}>
          <div className="spinner" style={{ margin: '0 auto 1rem' }}></div>
          <p style={{ color: 'var(--text-secondary)' }}>Consultando registros en Google Sheets...</p>
        </div>
      ) : error ? (
        <div style={{ padding: '1.5rem', backgroundColor: 'hsl(0, 100%, 97%)', border: '1px solid var(--danger)', borderRadius: '8px', color: 'var(--danger)' }}>
          <strong>Error al cargar registros:</strong> {error}
        </div>
      ) : filteredRegistros.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '3rem', border: '2px dashed var(--border)', borderRadius: '12px' }}>
          <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>📋</div>
          <h3 style={{ margin: '0 0 0.5rem', color: 'var(--text-primary)' }}>
            {searchTerm ? 'No se encontraron registros para la búsqueda' : 'No hay solicitudes registradas aún'}
          </h3>
          <p style={{ color: 'var(--text-secondary)', maxWidth: '450px', margin: '0 auto 1.5rem', fontSize: '0.9rem' }}>
            {searchTerm 
              ? 'Prueba con otro término de búsqueda o limpia el filtro.' 
              : 'Cada vez que generes un documento con el asistente, quedará guardado automáticamente aquí y en tu planilla de Google Sheets.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={onBackToForm}>
            Crear Nueva Solicitud
          </button>
        </div>
      ) : (
        <div className="table-responsive">
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid var(--border)', textAlign: 'left' }}>
                <th style={{ padding: '0.75rem' }}>Fecha</th>
                <th style={{ padding: '0.75rem' }}>RUT</th>
                <th style={{ padding: '0.75rem' }}>Nombre Completo</th>
                <th style={{ padding: '0.75rem' }}>Tipo de Licencia</th>
                <th style={{ padding: '0.75rem' }}>Empresa / Faena</th>
                <th style={{ padding: '0.75rem' }}>Cargo</th>
                <th style={{ padding: '0.75rem', textAlign: 'center' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filteredRegistros.map((reg) => {
                const rowKey = reg.id || reg.rut;
                const isDownloading = downloadingId === rowKey;
                return (
                  <tr key={rowKey} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '0.75rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      {formatDate(reg.created_at)}
                    </td>
                    <td style={{ padding: '0.75rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {reg.rut}
                    </td>
                    <td style={{ padding: '0.75rem', fontWeight: 600 }}>
                      {reg.nombre_completo}
                    </td>
                    <td style={{ padding: '0.75rem' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '0.25rem 0.6rem',
                          borderRadius: '999px',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          lineHeight: 1.3,
                          ...getLicenseBadgeStyle(reg.motivo_solicitud)
                        }}
                      >
                        {reg.motivo_solicitud || '-'}
                      </span>
                    </td>
                    <td style={{ padding: '0.75rem' }}>
                      <div style={{ fontWeight: 500 }}>{reg.empresa || '-'}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{reg.faena || '-'}</div>
                    </td>
                    <td style={{ padding: '0.75rem', color: 'var(--text-secondary)' }}>
                      {reg.cargo_desempeno || '-'}
                    </td>
                    <td style={{ padding: '0.75rem', textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        onClick={() => handleDownloadDocm(reg)}
                        disabled={isDownloading}
                        style={{
                          padding: '0.4rem 0.75rem',
                          fontSize: '0.82rem',
                          marginRight: '0.4rem',
                          backgroundColor: '#1d4ed8',
                          color: '#ffffff',
                          border: '1px solid #1e40af',
                          borderRadius: 'var(--radius-md)',
                          cursor: isDownloading ? 'wait' : 'pointer',
                          fontWeight: 600,
                          opacity: isDownloading ? 0.7 : 1,
                          transition: 'all var(--transition-fast)'
                        }}
                        title="Descargar archivo Word (.docm) de este registro"
                      >
                        {isDownloading ? '⏳ ...' : '📥 .docm'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onLoadRegistro(reg.datos_formulario, reg.nombre_completo, reg.rut, reg.motivo_solicitud)}
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.82rem', marginRight: '0.4rem' }}
                        title="Cargar estos datos en el formulario de asistente"
                      >
                        Cargar
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setSelectedRegistro(reg)}
                        style={{ padding: '0.4rem 0.65rem', fontSize: '0.82rem', marginRight: '0.4rem' }}
                        title="Ver detalle del registro"
                      >
                        👁 Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(reg)}
                        disabled={deletingId === reg.id}
                        style={{
                          padding: '0.4rem 0.7rem',
                          fontSize: '0.82rem',
                          backgroundColor: '#fee2e2',
                          color: '#b91c1c',
                          border: '1px solid #fca5a5',
                          borderRadius: 'var(--radius-md)',
                          cursor: deletingId === reg.id ? 'not-allowed' : 'pointer',
                          fontWeight: 600,
                          transition: 'all var(--transition-fast)'
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = '#ef4444';
                          e.currentTarget.style.color = '#ffffff';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = '#fee2e2';
                          e.currentTarget.style.color = '#b91c1c';
                        }}
                        title="Eliminar este registro"
                      >
                        {deletingId === reg.id ? '...' : '🗑️ Eliminar'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal de Detalle */}
      {selectedRegistro && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '1rem'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            maxWidth: '650px',
            width: '100%',
            maxHeight: '85vh',
            overflowY: 'auto',
            padding: '2rem',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>
                  Detalle de Solicitud
                </h3>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Registrado el {formatDate(selectedRegistro.created_at)}
                </span>
              </div>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setSelectedRegistro(null)}
                style={{ padding: '0.3rem 0.6rem', fontSize: '0.9rem' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
              <div><strong>Nombre:</strong> {selectedRegistro.nombre_completo}</div>
              <div><strong>RUT:</strong> {selectedRegistro.rut}</div>
              <div><strong>Tipo de Licencia:</strong> {selectedRegistro.motivo_solicitud}</div>
              <div><strong>Cargo:</strong> {selectedRegistro.cargo_desempeno}</div>
              <div><strong>Empresa:</strong> {selectedRegistro.empresa}</div>
              <div><strong>Faena:</strong> {selectedRegistro.faena}</div>
              <div style={{ gridColumn: 'span 2' }}><strong>Comuna:</strong> {selectedRegistro.comuna}</div>
            </div>

            <div style={{ marginBottom: '1.5rem' }}>
              <strong style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Datos JSON completos del formulario:
              </strong>
              <pre style={{
                backgroundColor: 'hsl(220, 20%, 96%)',
                padding: '1rem',
                borderRadius: '8px',
                fontSize: '0.78rem',
                maxHeight: '200px',
                overflowY: 'auto'
              }}>
                {JSON.stringify(selectedRegistro.datos_formulario, null, 2)}
              </pre>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => {
                  const reg = selectedRegistro;
                  handleDelete(reg);
                }}
                disabled={deletingId === selectedRegistro.id}
                style={{
                  padding: '0.5rem 1rem',
                  fontSize: '0.85rem',
                  backgroundColor: '#fee2e2',
                  color: '#b91c1c',
                  border: '1px solid #fca5a5',
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  fontWeight: 600
                }}
              >
                🗑️ Eliminar Registro
              </button>

              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handleDownloadDocm(selectedRegistro)}
                  disabled={downloadingId === (selectedRegistro.id || selectedRegistro.rut)}
                  style={{
                    padding: '0.5rem 1rem',
                    fontSize: '0.85rem',
                    backgroundColor: '#1d4ed8',
                    color: '#ffffff',
                    border: '1px solid #1e40af',
                    borderRadius: 'var(--radius-md)',
                    cursor: 'pointer',
                    fontWeight: 600
                  }}
                >
                  {downloadingId === (selectedRegistro.id || selectedRegistro.rut)
                    ? '⏳ Generando...'
                    : '📥 Descargar .docm'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const reg = selectedRegistro;
                    setSelectedRegistro(null);
                    onLoadRegistro(reg.datos_formulario, reg.nombre_completo, reg.rut, reg.motivo_solicitud);
                  }}
                >
                  ⚡ Cargar en Formulario
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
