/**
 * Plantilla HTML de los correos de Gestock. Tablas y estilos en linea porque
 * Gmail y Outlook ignoran <style> y CSS moderno.
 */
export interface ContenidoCorreo {
  titulo: string;
  parrafos: string[];
  /** Codigo de verificacion destacado. */
  codigo?: string;
  boton?: { texto: string; url: string };
  /** Texto pequeno al final (por ejemplo, "si no fuiste tu..."). */
  nota?: string;
}

const COLOR = {
  primario: '#0F766E',
  tinta: '#0B1220',
  texto: '#334155',
  suave: '#64748B',
  fondo: '#F1F5F9',
  borde: '#E2E8F0',
};

export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LOGO = `
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
  <td style="width:36px;height:36px;background:${COLOR.primario};border-radius:9px;text-align:center;vertical-align:middle;">
    <span style="font-family:Arial,sans-serif;font-size:20px;font-weight:700;color:#ffffff;line-height:36px;">G</span>
  </td>
  <td style="padding-left:10px;font-family:Arial,sans-serif;font-size:20px;font-weight:700;color:${COLOR.tinta};letter-spacing:-0.3px;">Gestock</td>
</tr></table>`;

export function plantillaCorreo(c: ContenidoCorreo): string {
  const parrafos = c.parrafos
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:${COLOR.texto};">${escaparHtml(p)}</p>`,
    )
    .join('');

  const codigo = c.codigo
    ? `<div style="margin:22px 0;padding:18px 0;background:${COLOR.fondo};border:1px solid ${COLOR.borde};border-radius:12px;text-align:center;">
         <span style="font-family:'Courier New',monospace;font-size:32px;font-weight:700;letter-spacing:10px;color:${COLOR.tinta};">${escaparHtml(c.codigo)}</span>
       </div>`
    : '';

  const boton = c.boton
    ? `<p style="margin:22px 0;"><a href="${escaparHtml(c.boton.url)}" style="display:inline-block;background:${COLOR.primario};color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-size:15px;font-weight:700;padding:12px 22px;border-radius:10px;">${escaparHtml(c.boton.texto)}</a></p>`
    : '';

  const nota = c.nota
    ? `<p style="margin:18px 0 0;font-family:Arial,sans-serif;font-size:13px;line-height:1.5;color:${COLOR.suave};">${escaparHtml(c.nota)}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaparHtml(c.titulo)}</title></head>
<body style="margin:0;padding:0;background:${COLOR.fondo};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR.fondo};padding:32px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
    <tr><td style="padding:0 4px 18px;">${LOGO}</td></tr>
    <tr><td style="background:#ffffff;border:1px solid ${COLOR.borde};border-radius:16px;padding:32px 28px;">
      <h1 style="margin:0 0 16px;font-family:Arial,sans-serif;font-size:22px;line-height:1.3;color:${COLOR.tinta};">${escaparHtml(c.titulo)}</h1>
      ${parrafos}${codigo}${boton}${nota}
    </td></tr>
    <tr><td style="padding:18px 6px 0;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:${COLOR.suave};text-align:center;">
      Gestock · Gestión de inventario para empresas<br>
      Este es un correo automático, no respondas a este mensaje.
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}
