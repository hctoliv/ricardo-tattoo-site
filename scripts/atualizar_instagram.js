#!/usr/bin/env node
// Atualiza reels/reels.json com as últimas postagens públicas do @ricardo.tattoooficial.
// Lê a página pública de incorporação do perfil (instagram.com/<perfil>/embed/), baixa as capas
// novas, converte para webp 360x640 (Python + Pillow) e mantém as 12 postagens mais recentes.
// Uso: node scripts/atualizar_instagram.js   (sai com código 0; imprime "SEM MUDANÇAS" ou "ATUALIZADO")
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PERFIL = 'ricardo.tattoooficial';
const MAX = 12;
const ROOT = path.resolve(__dirname, '..');
const JSON_PATH = path.join(ROOT, 'reels', 'reels.json');

const curta = (t, n = 90) => {
  t = (t || '')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')       // hashtags
    .replace(/(^|\s)@[\w.]+/g, ' ')          // menções
    .replace(/\bedit:?\s*$/i, ' ')
    .replace(/\(?\b\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/g, ' ') // telefones
    .replace(/\s+/g, ' ').replace(/\s+([!?.,])/g, '$1').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};
const dia = (ts) => new Date(ts * 1000).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const agora = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 16);

(async () => {
  const atual = fs.existsSync(JSON_PATH) ? JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')) : { perfil: PERFIL, reels: [] };
  const porCode = Object.fromEntries((atual.reels || []).map((r) => [r.code, r]));

  const b = await chromium.launch();
  const ctx = await b.newContext({ locale: 'pt-BR', viewport: { width: 540, height: 1400 } });
  const p = await ctx.newPage();
  // o Instagram às vezes não devolve os dados: tenta até 3 vezes antes de desistir
  let m = null;
  for (let i = 0; i < 3 && !m; i++) {
    if (i) await p.waitForTimeout(i * 20000);
    await p.goto(`https://www.instagram.com/${PERFIL}/embed/`, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
    m = (await p.content()).match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
  }
  if (!m) { console.error('ERRO: não encontrei os dados do perfil na página do Instagram.'); await b.close(); process.exit(2); }
  const ctxData = JSON.parse(JSON.parse('"' + m[1] + '"')).context;
  const midias = (ctxData.graphql_media || []).map((x) => x.shortcode_media);
  if (!midias.length) { console.error('ERRO: o Instagram não devolveu postagens.'); await b.close(); process.exit(2); }

  const novos = [];
  for (const s of midias) {
    const code = s.shortcode;
    const tipo = s.is_video ? 'reel' : (s.__typename === 'GraphSidecar' ? 'carrossel' : 'foto');
    const legenda = curta(((s.edge_media_to_caption || {}).edges || [])[0]?.node?.text || '');
    const base = {
      code,
      tipo,
      url: `https://www.instagram.com/${tipo === 'reel' ? 'reel' : 'p'}/${code}/`,
      capa: `reels/${code}.webp`,
      legenda,
      data: dia(s.taken_at_timestamp),
      views: s.video_view_count || (porCode[code] || {}).views || 0,
      likes: ((s.edge_liked_by || {}).count) ?? (porCode[code] || {}).likes ?? 0,
    };
    const arq = path.join(ROOT, base.capa);
    if (!fs.existsSync(arq)) {
      const src = (s.display_resources || []).slice(-1)[0]?.src || s.display_url;
      const r = await p.goto(src.replace(/\\\//g, '/'), { timeout: 45000 });
      const tmp = arq + '.src';
      fs.writeFileSync(tmp, await r.body());
      execFileSync('python3', ['-c', `
import sys
from PIL import Image, ImageOps
im = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB')
im = ImageOps.fit(im, (360, 640), Image.LANCZOS, centering=(0.5, 0.4))
im.save(sys.argv[2], 'WEBP', quality=80, method=6)
`, tmp, arq]);
      fs.unlinkSync(tmp);
      novos.push(code);
    }
    porCode[code] = { ...(porCode[code] || {}), ...base };
  }
  await b.close();

  const lista = Object.values(porCode)
    .map((r) => ({ tipo: 'reel', ...r }))
    .sort((a, b2) => (b2.data > a.data ? 1 : b2.data < a.data ? -1 : 0))
    .slice(0, MAX);

  // apaga capas que saíram da lista
  const manter = new Set(lista.map((r) => path.basename(r.capa)));
  for (const f of fs.readdirSync(path.join(ROOT, 'reels'))) {
    if (f.endsWith('.webp') && !manter.has(f)) fs.unlinkSync(path.join(ROOT, 'reels', f));
  }

  const antes = JSON.stringify((atual.reels || []).map((r) => [r.code, r.legenda]));
  const depois = JSON.stringify(lista.map((r) => [r.code, r.legenda]));
  if (antes === depois && !novos.length && !process.argv.includes('--forcar')) { console.log('SEM MUDANÇAS'); return; }
  fs.writeFileSync(JSON_PATH, JSON.stringify({ perfil: PERFIL, atualizado: agora(), reels: lista }, null, 1) + '\n');
  console.log(`ATUALIZADO: ${novos.length} postagem(ns) nova(s): ${novos.join(', ') || '-'}`);
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
