// Localização e provedor por IP com as bases abertas DB-IP Lite (cidade e ASN, CC BY 4.0), lidas do disco.
// Baixe com ferramentas/baixar-geo.sh; sem as bases, os campos ficam vazios.
'use strict';

const fs = require('fs');
const caminho = require('path');

const PASTA = process.env.GEO_PASTA || caminho.join(__dirname, 'geo');

async function abrirGeo() {
  let maxmind;
  try { maxmind = require('maxmind'); } catch { return () => ({}); }
  const abrir = async nome => {
    const arquivo = caminho.join(PASTA, nome);
    return fs.existsSync(arquivo) ? maxmind.open(arquivo) : null;
  };
  const [cidade, asn] = await Promise.all([abrir('dbip-city-lite.mmdb'), abrir('dbip-asn-lite.mmdb')]);
  return ip => {
    const c = cidade ? cidade.get(ip) || {} : {};
    const a = asn ? asn.get(ip) || {} : {};
    const arred = n => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : null);
    return {
      pais: (c.country && c.country.iso_code) || (c.registered_country && c.registered_country.iso_code) || '',
      cidade: (c.city && c.city.names && (c.city.names['pt-BR'] || c.city.names.en)) || '',
      lat: arred(c.location && c.location.latitude),
      lon: arred(c.location && c.location.longitude),
      asn: a.autonomous_system_number || 0,
      provedor: a.autonomous_system_organization || '',
    };
  };
}

module.exports = { abrirGeo };
