import React, { useState, useEffect, useRef, useMemo } from 'react';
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

const IconSearch = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </svg>
);

const IconDownload = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

const IconLoad = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

const IconEye = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconTrash = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
  </svg>
);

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
  const [licenseFilter, setLicenseFilter] = useState<string>('ALL');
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

  const uniqueLicenses = useMemo(() => {
    const set = new Set<string>();
    registros.forEach(r => {
      if (r.motivo_solicitud && r.motivo_solicitud.trim()) {
        set.add(r.motivo_solicitud.trim());
      }
    });
    return Array.from(set);
  }, [registros]);

  const filteredRegistros = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return registros.filter(r => {
      if (licenseFilter !== 'ALL' && (r.motivo_solicitud || '').trim() !== licenseFilter) {
        return false;
      }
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
  }, [registros, searchTerm, licenseFilter]);

  const formatDateParts = (isoString?: string): { date: string; time: string } => {
    if (!isoString) return { date: '-', time: '' };
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return { date: isoString, time: '' };
      const date = d.toLocaleDateString('es-CL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      });
      const time = d.toLocaleTimeString('es-CL', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
      return { date, time };
    } catch {
      return { date: isoString, time: '' };
    }
  };

  const getShortLicenseLabel = (motivo: string) => {
    const m = motivo.toLowerCase();
    if (m.includes('programador')) return 'Programador';
    if (m.includes('químic') || m.includes('quimic')) return 'Químicos';
    if (m.includes('explosiv')) return 'Explosivos';
    return motivo;
  };

  const getLicenseBadgeStyle = (motivo?: string): React.CSSProperties => {
    const m = (motivo || '').toLowerCase();
    if (m.includes('programador') || m.includes('calculista')) {
      return {
        backgroundColor: 'hsl(262, 80%, 95%)',
        color: 'hsl(262, 70%, 36%)',
        border: '1px solid hsl(262, 70%, 84%)'
      };
    }
    if (m.includes('químic') || m.includes('quimic')) {
      return {
        backgroundColor: 'hsl(35, 95%, 93%)',
        color: 'hsl(28, 85%, 30%)',
        border: '1px solid hsl(35, 85%, 78%)'
      };
    }
    return {
      backgroundColor: 'hsl(214, 90%, 95%)',
      color: 'hsl(214, 75%, 32%)',
      border: '1px solid hsl(214, 80%, 82%)'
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
    <div className="wizard-card registros-panel">
      {/* Cabecera */}
      <div className="panel-header-flex" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
            Historial de Solicitudes Registradas
          </h2>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
            Descarga directamente el documento Word (.docm) o carga un registro previo en el asistente.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{
            fontSize: '0.78rem',
            padding: '0.3rem 0.7rem',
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
            style={{ padding: '0.45rem 0.85rem', fontSize: '0.84rem' }}
          >
            ↻ Actualizar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onBackToForm}
            style={{ padding: '0.45rem 0.9rem', fontSize: '0.84rem' }}
          >
            Ir al Formulario
          </button>
        </div>
      </div>

      {/* Barra de Búsqueda + Filtros por Licencia */}
      <div className="registros-toolbar">
        <div className="registros-search-wrap">
          <span className="registros-search-icon">
            <IconSearch />
          </span>
          <input
            type="text"
            className="registros-search-input"
            placeholder="Buscar por RUT, Nombre, Licencia, Faena o Cargo..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              type="button"
              className="registros-search-clear"
              onClick={() => setSearchTerm('')}
              aria-label="Limpiar búsqueda"
              title="Limpiar búsqueda"
            >
              ✕
            </button>
          )}
        </div>

        {uniqueLicenses.length > 1 && (
          <div className="registros-filter-pills">
            <button
              type="button"
              className={`registros-filter-pill ${licenseFilter === 'ALL' ? 'active' : ''}`}
              onClick={() => setLicenseFilter('ALL')}
            >
              Todas ({registros.length})
            </button>
            {uniqueLicenses.map((lic) => (
              <button
                key={lic}
                type="button"
                className={`registros-filter-pill ${licenseFilter === lic ? 'active' : ''}`}
                onClick={() => setLicenseFilter(lic)}
                title={lic}
              >
                {getShortLicenseLabel(lic)}
              </button>
            ))}
          </div>
        )}

        <div className="registros-count">
          Mostrando <strong>{filteredRegistros.length}</strong> de {registros.length}
        </div>
      </div>

      {/* Contenido */}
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
            {searchTerm || licenseFilter !== 'ALL' ? 'No se encontraron registros para el filtro actual' : 'No hay solicitudes registradas aún'}
          </h3>
          <p style={{ color: 'var(--text-secondary)', maxWidth: '450px', margin: '0 auto 1.5rem', fontSize: '0.9rem' }}>
            {searchTerm || licenseFilter !== 'ALL'
              ? 'Prueba con otro término de búsqueda o selecciona "Todas" en los filtros.'
              : 'Cada vez que generes un documento con el asistente, quedará guardado automáticamente aquí y en tu planilla de Google Sheets.'}
          </p>
          {searchTerm || licenseFilter !== 'ALL' ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSearchTerm('');
                setLicenseFilter('ALL');
              }}
            >
              Limpiar filtros
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={onBackToForm}>
              Crear Nueva Solicitud
            </button>
          )}
        </div>
      ) : (
        <>
          {/* VISTA ESCRITORIO: 5 columnas equilibradas, 0 desbordes */}
          <div className="registros-table-wrap">
            <table className="registros-table">
              <thead>
                <tr>
                  <th style={{ width: '108px' }}>Fecha</th>
                  <th style={{ width: '25%' }}>Solicitante / RUT</th>
                  <th style={{ width: '20%' }}>Tipo de Licencia</th>
                  <th style={{ width: '25%' }}>Cargo / Empresa y Faena</th>
                  <th style={{ textAlign: 'right', width: '230px' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredRegistros.map((reg) => {
                  const rowKey = reg.id || reg.rut;
                  const isDownloading = downloadingId === rowKey;
                  const isDeleting = deletingId === reg.id;
                  const { date, time } = formatDateParts(reg.created_at);

                  return (
                    <tr key={rowKey}>
                      <td className="registros-cell-date">
                        <div className="registros-date-main">{date}</div>
                        {time && <div className="registros-date-time">{time} hrs</div>}
                      </td>

                      <td>
                        <div className="registros-person-name">{reg.nombre_completo}</div>
                        <div className="registros-person-rut">{reg.rut}</div>
                      </td>

                      <td>
                        <span
                          className="registros-license-badge"
                          style={getLicenseBadgeStyle(reg.motivo_solicitud)}
                        >
                          {reg.motivo_solicitud || '-'}
                        </span>
                      </td>

                      <td>
                        <div className="registros-role-main">{reg.cargo_desempeno || '-'}</div>
                        <div className="registros-role-sub">
                          {reg.faena || '-'}
                          {reg.empresa ? ` · ${reg.empresa}` : ''}
                        </div>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <div className="registros-actions">
                          <button
                            type="button"
                            className="reg-action-btn reg-action-download"
                            onClick={() => handleDownloadDocm(reg)}
                            disabled={isDownloading}
                            title="Descargar documento Word (.docm)"
                          >
                            <IconDownload />
                            <span>{isDownloading ? '...' : '.docm'}</span>
                          </button>

                          <button
                            type="button"
                            className="reg-action-btn reg-action-load"
                            onClick={() => onLoadRegistro(reg.datos_formulario, reg.nombre_completo, reg.rut, reg.motivo_solicitud)}
                            title="Cargar estos datos en el formulario asistente"
                          >
                            <IconLoad />
                            <span>Cargar</span>
                          </button>

                          <button
                            type="button"
                            className="reg-action-btn reg-action-icon reg-action-view"
                            onClick={() => setSelectedRegistro(reg)}
                            aria-label="Ver detalle del registro"
                            title="Ver detalle completo"
                          >
                            <IconEye />
                          </button>

                          <button
                            type="button"
                            className="reg-action-btn reg-action-icon reg-action-delete"
                            onClick={() => handleDelete(reg)}
                            disabled={isDeleting}
                            aria-label="Eliminar registro"
                            title="Eliminar registro"
                          >
                            {isDeleting ? '…' : <IconTrash />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* VISTA TABLET / MÓVIL: Tarjetas con todos los botones visibles */}
          <div className="registros-cards">
            {filteredRegistros.map((reg) => {
              const rowKey = reg.id || reg.rut;
              const isDownloading = downloadingId === rowKey;
              const isDeleting = deletingId === reg.id;
              const { date, time } = formatDateParts(reg.created_at);

              return (
                <div key={rowKey} className="registro-card">
                  <div className="registro-card-top">
                    <span
                      className="registros-license-badge"
                      style={getLicenseBadgeStyle(reg.motivo_solicitud)}
                    >
                      {reg.motivo_solicitud || '-'}
                    </span>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                      {date}{time ? ` · ${time}` : ''}
                    </span>
                  </div>

                  <div>
                    <div className="registros-person-name" style={{ fontSize: '0.96rem' }}>
                      {reg.nombre_completo}
                    </div>
                    <div className="registros-person-rut">{reg.rut}</div>
                  </div>

                  <div className="registro-card-meta">
                    <div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Cargo</div>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{reg.cargo_desempeno || '-'}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Faena / Empresa</div>
                      <div style={{ color: 'var(--text-primary)' }}>{reg.faena || '-'}</div>
                      {reg.empresa && <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{reg.empresa}</div>}
                    </div>
                  </div>

                  <div className="registro-card-actions">
                    <button
                      type="button"
                      className="reg-action-btn reg-action-download"
                      onClick={() => handleDownloadDocm(reg)}
                      disabled={isDownloading}
                    >
                      <IconDownload />
                      <span>{isDownloading ? 'Generando...' : 'Descargar .docm'}</span>
                    </button>

                    <button
                      type="button"
                      className="reg-action-btn reg-action-load"
                      onClick={() => onLoadRegistro(reg.datos_formulario, reg.nombre_completo, reg.rut, reg.motivo_solicitud)}
                    >
                      <IconLoad />
                      <span>Cargar</span>
                    </button>

                    <button
                      type="button"
                      className="reg-action-btn reg-action-icon reg-action-view"
                      onClick={() => setSelectedRegistro(reg)}
                      aria-label="Ver detalle"
                      title="Ver detalle"
                    >
                      <IconEye />
                    </button>

                    <button
                      type="button"
                      className="reg-action-btn reg-action-icon reg-action-delete"
                      onClick={() => handleDelete(reg)}
                      disabled={isDeleting}
                      aria-label="Eliminar registro"
                      title="Eliminar registro"
                    >
                      {isDeleting ? '…' : <IconTrash />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Modal de Detalle */}
      {selectedRegistro && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.55)',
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
            padding: '1.75rem',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.9rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>
                  Detalle de Solicitud
                </h3>
                <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  Registrado el {formatDateParts(selectedRegistro.created_at).date} {formatDateParts(selectedRegistro.created_at).time}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSelectedRegistro(null)}
                style={{ padding: '0.35rem 0.65rem', fontSize: '0.9rem' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem', marginBottom: '1.25rem', fontSize: '0.88rem' }}>
              <div><strong>Nombre:</strong><div>{selectedRegistro.nombre_completo}</div></div>
              <div><strong>RUT:</strong><div>{selectedRegistro.rut}</div></div>
              <div>
                <strong>Tipo de Licencia:</strong>
                <div style={{ marginTop: '0.2rem' }}>
                  <span className="registros-license-badge" style={getLicenseBadgeStyle(selectedRegistro.motivo_solicitud)}>
                    {selectedRegistro.motivo_solicitud}
                  </span>
                </div>
              </div>
              <div><strong>Cargo:</strong><div>{selectedRegistro.cargo_desempeno}</div></div>
              <div><strong>Empresa:</strong><div>{selectedRegistro.empresa}</div></div>
              <div><strong>Faena:</strong><div>{selectedRegistro.faena}</div></div>
              <div><strong>Comuna:</strong><div>{selectedRegistro.comuna}</div></div>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <strong style={{ display: 'block', marginBottom: '0.45rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Datos completos del formulario (JSON):
              </strong>
              <pre style={{
                backgroundColor: 'hsl(220, 20%, 96%)',
                padding: '0.9rem',
                borderRadius: '8px',
                fontSize: '0.76rem',
                maxHeight: '190px',
                overflowY: 'auto',
                margin: 0
              }}>
                {JSON.stringify(selectedRegistro.datos_formulario, null, 2)}
              </pre>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem' }}>
              <button
                type="button"
                className="reg-action-btn reg-action-delete"
                style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.84rem' }}
                onClick={() => handleDelete(selectedRegistro)}
                disabled={deletingId === selectedRegistro.id}
              >
                <IconTrash />
                <span>Eliminar</span>
              </button>

              <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="reg-action-btn reg-action-download"
                  style={{ height: '38px', padding: '0 1rem', fontSize: '0.84rem' }}
                  onClick={() => handleDownloadDocm(selectedRegistro)}
                  disabled={downloadingId === (selectedRegistro.id || selectedRegistro.rut)}
                >
                  <IconDownload />
                  <span>
                    {downloadingId === (selectedRegistro.id || selectedRegistro.rut)
                      ? 'Generando...'
                      : 'Descargar .docm'}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: '0.5rem 1rem', fontSize: '0.84rem' }}
                  onClick={() => {
                    const reg = selectedRegistro;
                    setSelectedRegistro(null);
                    onLoadRegistro(reg.datos_formulario, reg.nombre_completo, reg.rut, reg.motivo_solicitud);
                  }}
                >
                  Cargar en Formulario
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
