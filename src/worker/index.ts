// Worker do site "Merchan · Acompanhamento de promotores" (Oniz).
// Serve o site (assets) e a API /api/* com o banco D1. O cálculo roda no navegador do administrador;
// o servidor só confere login/permissões e guarda/entrega dados já prontos (comprimidos em gzip),
// para ficar dentro do limite de CPU do plano gratuito.

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Segredo usado no hash das senhas (Cloudflare → Worker → Settings → Variables and Secrets). */
  SEGREDO_SENHAS: string;
  /** Chave pedida só uma vez, para criar o primeiro administrador. */
  CHAVE_INSTALACAO: string;
}

const DIAS_SESSAO = 30;
const MAX_TENTATIVAS_USUARIO = 10;
const MAX_TENTATIVAS_IP = 40;
const JANELA_TENTATIVAS_MS = 15 * 60 * 1000;
const PARTE = 1_800_000; // bytes por linha no D1 (limite 2 MB)

const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS usuarios (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL UNIQUE, papel TEXT NOT NULL, sup TEXT, salt TEXT NOT NULL, hash TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL, ultimo_acesso TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessoes (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, expira INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tentativas (chave TEXT NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS tentativas_chave ON tentativas (chave, ts)`,
  `CREATE TABLE IF NOT EXISTS objetos (chave TEXT NOT NULL, parte INTEGER NOT NULL, dados BLOB NOT NULL, PRIMARY KEY (chave, parte))`,
  `CREATE TABLE IF NOT EXISTS objetos_info (chave TEXT PRIMARY KEY, versao TEXT NOT NULL, partes INTEGER NOT NULL, tamanho INTEGER NOT NULL, atualizado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS carteiras (id INTEGER PRIMARY KEY AUTOINCREMENT, criado_em TEXT NOT NULL, autor TEXT NOT NULL, origem TEXT NOT NULL, descricao TEXT NOT NULL, pares INTEGER NOT NULL, dados BLOB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS pedidos (id INTEGER PRIMARY KEY AUTOINCREMENT, criado_em TEXT NOT NULL, autor_id INTEGER NOT NULL, autor_nome TEXT NOT NULL, sup TEXT NOT NULL, tipo TEXT NOT NULL, dados TEXT NOT NULL, resumo TEXT NOT NULL, impacto TEXT, status TEXT NOT NULL, decidido_em TEXT, decidido_por TEXT, motivo TEXT)`,
  `CREATE INDEX IF NOT EXISTS pedidos_status ON pedidos (status, id)`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
];

let esquemaPronto = false;
async function garantirEsquema(db: D1Database) {
  if (esquemaPronto) return;
  await db.batch(ESQUEMA.map((s) => db.prepare(s)));
  // colunas acrescentadas depois da primeira versão (ignora se já existem)
  for (const alt of ['ALTER TABLE usuarios ADD COLUMN senha_cifrada TEXT']) {
    try { await db.prepare(alt).run(); } catch { /* coluna já existe */ }
  }
  esquemaPronto = true;
}

// ---------- utilidades ----------
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const agoraIso = () => new Date().toISOString();

function json(dados: unknown, status = 200, extra: HeadersInit = {}) {
  return new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
}
const erro = (msg: string, status = 400) => json({ erro: msg }, status);

async function hmac(chave: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(chave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
async function sha256(s: string) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}
function aleatorio(n: number) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return hex(b.buffer);
}
function iguais(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const SILABAS = ['ba', 'be', 'bi', 'bo', 'bu', 'ca', 'ce', 'co', 'da', 'de', 'di', 'do', 'fa', 'fe', 'fi', 'fo', 'ga', 'go', 'gu', 'ja', 'jo', 'la', 'le', 'li', 'lo', 'lu', 'ma', 'me', 'mi', 'mo', 'mu', 'na', 'ne', 'ni', 'no', 'pa', 'pe', 'pi', 'po', 'ra', 're', 'ri', 'ro', 'sa', 'se', 'si', 'so', 'ta', 'te', 'ti', 'to', 'va', 've', 'vi', 'vo', 'za'];
/** Senha fácil de digitar no celular: 4 sílabas + 2 números (ex.: "malevoti48"). */
function gerarSenha() {
  const b = new Uint32Array(6);
  crypto.getRandomValues(b);
  let s = '';
  for (let i = 0; i < 4; i++) s += SILABAS[b[i] % SILABAS.length];
  return s + String(b[4] % 10) + String(b[5] % 10);
}

// Cópia criptografada (AES-GCM) das senhas geradas pelo site, para o administrador consultar.
// A chave vem do segredo SEGREDO_SENHAS; a senha do administrador nunca é guardada assim.
async function chaveCofre(env: Env) {
  const k = await crypto.subtle.digest('SHA-256', enc.encode(`cofre:${env.SEGREDO_SENHAS}`));
  return crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const deb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function cifrar(env: Env, senha: string) {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveCofre(env), enc.encode(senha)));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return b64(out);
}
async function decifrar(env: Env, v: string) {
  const b = deb64(v);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, await chaveCofre(env), b.subarray(12));
  return new TextDecoder().decode(pt);
}

async function hashSenha(env: Env, salt: string, senha: string) {
  return hmac(env.SEGREDO_SENHAS, `${salt}:${senha}`);
}

function lerCookie(req: Request, nome: string) {
  const c = req.headers.get('cookie') || '';
  for (const p of c.split(';')) {
    const [k, ...v] = p.trim().split('=');
    if (k === nome) return v.join('=');
  }
  return null;
}

type Usuario = { id: number; nome: string; papel: 'admin' | 'gerente' | 'supervisor'; sup: string | null; ativo: number };

async function usuarioDaSessao(req: Request, env: Env): Promise<Usuario | null> {
  const t = lerCookie(req, 'sessao');
  if (!t || !/^[0-9a-f]{64}$/.test(t)) return null;
  const h = await sha256(t);
  const r = await env.DB.prepare(
    `SELECT u.id, u.nome, u.papel, u.sup, u.ativo, s.expira FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token = ?`,
  ).bind(h).first<Usuario & { expira: number }>();
  if (!r || !r.ativo || r.expira < Date.now()) return null;
  return r;
}

function cookieSessao(token: string, maxAge: number) {
  return `sessao=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

// ---------- objetos (gzip guardado em partes) ----------
async function lerObjeto(env: Env, chave: string): Promise<{ dados: Uint8Array; versao: string } | null> {
  const info = await env.DB.prepare(`SELECT versao, partes, tamanho FROM objetos_info WHERE chave = ?`).bind(chave).first<{ versao: string; partes: number; tamanho: number }>();
  if (!info) return null;
  const { results } = await env.DB.prepare(`SELECT dados FROM objetos WHERE chave = ? ORDER BY parte`).bind(chave).all<{ dados: ArrayBuffer | number[] }>();
  const out = new Uint8Array(info.tamanho);
  let p = 0;
  for (const r of results) {
    const b = new Uint8Array(r.dados as ArrayBuffer); // o D1 devolve BLOB como lista de números
    out.set(b, p);
    p += b.length;
  }
  return { dados: out, versao: info.versao };
}

function gravarObjeto(env: Env, chave: string, dados: Uint8Array, versao: string): D1PreparedStatement[] {
  const st: D1PreparedStatement[] = [env.DB.prepare(`DELETE FROM objetos WHERE chave = ?`).bind(chave)];
  let partes = 0;
  for (let i = 0; i < dados.length || partes === 0; i += PARTE) {
    st.push(env.DB.prepare(`INSERT INTO objetos (chave, parte, dados) VALUES (?, ?, ?)`).bind(chave, partes, dados.subarray(i, i + PARTE)));
    partes++;
  }
  st.push(env.DB.prepare(`INSERT OR REPLACE INTO objetos_info (chave, versao, partes, tamanho, atualizado_em) VALUES (?, ?, ?, ?, ?)`).bind(chave, versao, partes, dados.length, agoraIso()));
  return st;
}

/** Entrega um objeto gzip direto (o navegador descomprime); 304 se a versão não mudou. */
async function entregarObjeto(req: Request, env: Env, chave: string) {
  const info = await env.DB.prepare(`SELECT versao FROM objetos_info WHERE chave = ?`).bind(chave).first<{ versao: string }>();
  if (!info) return erro('Ainda não há dados publicados.', 404);
  // a etiqueta leva o nome do objeto: painéis publicados juntos têm a mesma versão, e o painel geral
  // guardado pelo navegador (admin) não pode ser reaproveitado quando um supervisor entra no mesmo navegador
  const etag = `"${chave.replace(/[^\w:-]/g, '_')}:${info.versao}"`;
  const cab = { etag, 'cache-control': 'private, no-cache', vary: 'Cookie' };
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: cab });
  const o = await lerObjeto(env, chave);
  if (!o) return erro('Ainda não há dados publicados.', 404);
  return new Response(o.dados as unknown as BodyInit, {
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip', ...cab },
    encodeBody: 'manual',
  } as ResponseInit);
}

async function meta(env: Env, k: string) {
  return (await env.DB.prepare(`SELECT v FROM meta WHERE k = ?`).bind(k).first<{ v: string }>())?.v ?? null;
}
const setMeta = (env: Env, k: string, v: string) => env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)`).bind(k, v);

// ---------- rotas ----------
async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const caminho = url.pathname.replace(/^\/api/, '');
  const metodo = req.method;
  const ip = req.headers.get('cf-connecting-ip') || 'local';

  if (caminho === '/saude') return json({ ok: true });

  if (caminho === '/inicio' && metodo === 'GET') {
    const temAdmin = await env.DB.prepare(`SELECT 1 FROM usuarios WHERE papel = 'admin' LIMIT 1`).first();
    const { results } = await env.DB.prepare(`SELECT id, nome, papel FROM usuarios WHERE ativo = 1 ORDER BY CASE papel WHEN 'supervisor' THEN 0 WHEN 'gerente' THEN 1 ELSE 2 END, nome`).all();
    return json({ precisaInstalar: !temAdmin, usuarios: results });
  }

  if (caminho === '/instalar' && metodo === 'POST') {
    const b = await req.json<{ chave: string; nome: string; senha: string }>();
    if (await env.DB.prepare(`SELECT 1 FROM usuarios WHERE papel = 'admin' LIMIT 1`).first()) return erro('O administrador já foi criado.', 409);
    if (!env.CHAVE_INSTALACAO || !env.SEGREDO_SENHAS) return erro('Faltam os segredos do site na Cloudflare.', 503);
    if (await bloqueado(env, `ip:${ip}`, MAX_TENTATIVAS_IP)) return erro('Muitas tentativas. Aguarde 15 minutos.', 429);
    if (!iguais(await sha256(b.chave || ''), await sha256(env.CHAVE_INSTALACAO))) {
      await registrarFalha(env, `ip:${ip}`);
      return erro('Chave de instalação incorreta.', 403);
    }
    b.senha = (b.senha || '').trim();
    if (!b.nome?.trim() || b.senha.length < 8) return erro('Informe o nome e uma senha com pelo menos 8 caracteres.');
    const salt = aleatorio(16);
    await env.DB.prepare(`INSERT INTO usuarios (nome, papel, sup, salt, hash, criado_em) VALUES (?, 'admin', NULL, ?, ?, ?)`)
      .bind(b.nome.trim(), salt, await hashSenha(env, salt, b.senha), agoraIso()).run();
    return json({ ok: true });
  }

  if (caminho === '/entrar' && metodo === 'POST') {
    const b = await req.json<{ id: number; senha: string }>();
    if (!env.SEGREDO_SENHAS) return erro('Faltam os segredos do site na Cloudflare.', 503);
    const kU = `u:${Number(b.id)}`, kI = `ip:${ip}`;
    if ((await bloqueado(env, kU, MAX_TENTATIVAS_USUARIO)) || (await bloqueado(env, kI, MAX_TENTATIVAS_IP)))
      return erro('Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.', 429);
    const u = await env.DB.prepare(`SELECT id, salt, hash, ativo FROM usuarios WHERE id = ?`).bind(Number(b.id)).first<{ id: number; salt: string; hash: string; ativo: number }>();
    const h = u ? await hashSenha(env, u.salt, String(b.senha || '').trim()) : '';
    if (!u || !u.ativo || !iguais(h, u.hash)) {
      await registrarFalha(env, kU);
      await registrarFalha(env, kI);
      return erro('Senha incorreta.', 401);
    }
    const token = aleatorio(32);
    const expira = Date.now() + DIAS_SESSAO * 86400000;
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO sessoes (token, usuario_id, expira) VALUES (?, ?, ?)`).bind(await sha256(token), u.id, expira),
      env.DB.prepare(`UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?`).bind(agoraIso(), u.id),
      env.DB.prepare(`DELETE FROM sessoes WHERE expira < ?`).bind(Date.now()),
      env.DB.prepare(`DELETE FROM tentativas WHERE chave = ? OR ts < ?`).bind(kU, Date.now() - JANELA_TENTATIVAS_MS),
    ]);
    return json({ ok: true }, 200, { 'set-cookie': cookieSessao(token, DIAS_SESSAO * 86400) });
  }

  if (caminho === '/sair' && metodo === 'POST') {
    const t = lerCookie(req, 'sessao');
    if (t) await env.DB.prepare(`DELETE FROM sessoes WHERE token = ?`).bind(await sha256(t)).run();
    return json({ ok: true }, 200, { 'set-cookie': cookieSessao('', 0) });
  }

  // ---- a partir daqui, só com login ----
  const eu = await usuarioDaSessao(req, env);
  if (!eu) return erro('Faça login de novo.', 401);
  const admin = eu.papel === 'admin';

  if (caminho === '/eu') {
    // renova o registro de acesso no máximo 1x por dia
    return json({ id: eu.id, nome: eu.nome, papel: eu.papel, sup: eu.sup });
  }

  if (caminho === '/painel' && metodo === 'GET') {
    const mes = url.searchParams.get('mes');
    const base = mes && /^\d{4}-\d{2}$/.test(mes) ? `fech:${mes}:` : '';
    if (eu.papel === 'supervisor') {
      if (!eu.sup) return erro('Seu usuário não está ligado a um supervisor. Fale com o Bruno.', 403);
      const r = await entregarObjeto(req, env, `${base}painel:sup:${eu.sup}`);
      if (r.status === 404) return erro('Ainda não há dados da sua equipe.', 404);
      return r;
    }
    return entregarObjeto(req, env, `${base}painel:geral`);
  }

  if (caminho === '/meses' && metodo === 'GET') {
    const v = await meta(env, 'meses_fechados');
    return json({ meses: v ? JSON.parse(v) : [] });
  }

  if (caminho === '/catalogo' && metodo === 'GET') return entregarObjeto(req, env, 'catalogo');

  if (caminho === '/pedidos' && metodo === 'GET') {
    const q = eu.papel === 'supervisor'
      ? env.DB.prepare(`SELECT * FROM pedidos WHERE sup = ? ORDER BY id DESC LIMIT 200`).bind(eu.sup || '')
      : env.DB.prepare(`SELECT * FROM pedidos ORDER BY CASE status WHEN 'aguardando' THEN 0 ELSE 1 END, id DESC LIMIT 300`);
    const { results } = await q.all<Record<string, unknown>>();
    return json({ pedidos: results.map(pedidoSaida) });
  }

  if (caminho === '/pedidos' && metodo === 'POST') {
    const b = await req.json<{ sup: string; tipo: string; dados: unknown; resumo: string; impacto: unknown }>();
    if (!['incluir', 'retirar', 'transferir', 'industrias'].includes(b.tipo)) return erro('Tipo de pedido inválido.');
    const sup = eu.papel === 'supervisor' ? eu.sup : String(b.sup || '');
    if (!sup) return erro('Supervisor não informado.');
    const d = b.dados as { rv?: string; cod?: string };
    if (!d?.rv || !d?.cod) return erro('Pedido incompleto.');
    const aberto = await env.DB.prepare(`SELECT id FROM pedidos WHERE status = 'aguardando' AND json_extract(dados, '$.cod') = ?`).bind(String(d.cod)).first();
    if (aberto) return erro('Já existe um pedido aguardando aprovação para esta loja.', 409);
    const r = await env.DB.prepare(
      `INSERT INTO pedidos (criado_em, autor_id, autor_nome, sup, tipo, dados, resumo, impacto, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aguardando') RETURNING id`,
    ).bind(agoraIso(), eu.id, eu.nome, sup, b.tipo, JSON.stringify(b.dados).slice(0, 4000), String(b.resumo || '').slice(0, 500), b.impacto ? JSON.stringify(b.impacto) : null).first<{ id: number }>();
    return json({ ok: true, id: r?.id });
  }

  const mCancel = caminho.match(/^\/pedidos\/(\d+)\/cancelar$/);
  if (mCancel && metodo === 'POST') {
    const r = await env.DB.prepare(`UPDATE pedidos SET status = 'cancelado', decidido_em = ?, decidido_por = ? WHERE id = ? AND status = 'aguardando' AND (autor_id = ? OR ? = 1)`)
      .bind(agoraIso(), eu.nome, Number(mCancel[1]), eu.id, admin ? 1 : 0).run();
    if (!r.meta.changes) return erro('Este pedido não pode mais ser cancelado.', 409);
    return json({ ok: true });
  }

  // ---- administrador ----
  if (!caminho.startsWith('/admin/')) return erro('Não encontrado.', 404);
  if (!admin) return erro('Só o administrador pode fazer isso.', 403);
  const a = caminho.slice(6);

  const mObj = a.match(/^\/obj\/([a-z]+)$/);
  if (mObj && metodo === 'GET') {
    if (!['vendas', 'objetivo', 'config', 'pendencias', 'catalogo'].includes(mObj[1])) return erro('Não encontrado.', 404);
    return entregarObjeto(req, env, mObj[1]);
  }

  if (a === '/estado' && metodo === 'GET') {
    const ativa = await meta(env, 'carteira_ativa');
    const rev = (await meta(env, 'rev')) || '0';
    const { results } = await env.DB.prepare(`SELECT chave, versao, tamanho, atualizado_em FROM objetos_info WHERE chave NOT LIKE 'fech:%'`).all();
    const meses = await meta(env, 'meses_fechados');
    return json({ carteiraAtiva: ativa ? Number(ativa) : null, rev: Number(rev), objetos: results, meses: meses ? JSON.parse(meses) : [] });
  }

  if (a === '/carteiras' && metodo === 'GET') {
    const { results } = await env.DB.prepare(`SELECT id, criado_em, autor, origem, descricao, pares FROM carteiras ORDER BY id DESC LIMIT 60`).all();
    return json({ carteiras: results, ativa: Number((await meta(env, 'carteira_ativa')) || 0) || null });
  }

  const mCart = a.match(/^\/carteiras\/(\d+)$/);
  if (mCart && metodo === 'GET') {
    const r = await env.DB.prepare(`SELECT dados FROM carteiras WHERE id = ?`).bind(Number(mCart[1])).first<{ dados: ArrayBuffer | number[] }>();
    if (!r) return erro('Versão não encontrada.', 404);
    return new Response(new Uint8Array(r.dados as ArrayBuffer) as unknown as BodyInit, { headers: { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip', 'cache-control': 'private, max-age=31536000, immutable' }, encodeBody: 'manual' } as ResponseInit);
  }

  if (a === '/publicar' && metodo === 'POST') return publicar(req, env, eu);

  const mRec = a.match(/^\/pedidos\/(\d+)\/recusar$/);
  if (mRec && metodo === 'POST') {
    const b = await req.json<{ motivo: string }>();
    if (!b.motivo?.trim()) return erro('Escreva o motivo da recusa.');
    const r = await env.DB.prepare(`UPDATE pedidos SET status = 'recusado', decidido_em = ?, decidido_por = ?, motivo = ? WHERE id = ? AND status = 'aguardando'`)
      .bind(agoraIso(), eu.nome, b.motivo.trim().slice(0, 500), Number(mRec[1])).run();
    if (!r.meta.changes) return erro('Este pedido não está mais aguardando.', 409);
    return json({ ok: true });
  }

  if (a === '/usuarios' && metodo === 'GET') {
    const { results } = await env.DB.prepare(`SELECT id, nome, papel, sup, ativo, criado_em, ultimo_acesso, senha_cifrada FROM usuarios ORDER BY papel, nome`).all<Record<string, unknown>>();
    const usuarios = [];
    for (const r of results) {
      let senha: string | null = null;
      if (r.senha_cifrada && r.papel !== 'admin') {
        try { senha = await decifrar(env, String(r.senha_cifrada)); } catch { senha = null; }
      }
      const { senha_cifrada: _x, ...resto } = r;
      usuarios.push({ ...resto, senha });
    }
    return json({ usuarios });
  }
  if (a === '/usuarios' && metodo === 'POST') {
    const b = await req.json<{ nome: string; papel: string; sup?: string }>();
    const nome = (b.nome || '').trim();
    if (!nome) return erro('Informe o nome.');
    if (!['gerente', 'supervisor', 'admin'].includes(b.papel)) return erro('Perfil inválido.');
    if (b.papel === 'supervisor' && !b.sup) return erro('Escolha a qual supervisor do roteiro este login corresponde.');
    const senha = gerarSenha();
    const salt = aleatorio(16);
    try {
      await env.DB.prepare(`INSERT INTO usuarios (nome, papel, sup, salt, hash, criado_em, senha_cifrada) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(nome, b.papel, b.papel === 'supervisor' ? String(b.sup) : null, salt, await hashSenha(env, salt, senha), agoraIso(), b.papel === 'admin' ? null : await cifrar(env, senha)).run();
    } catch {
      return erro('Já existe um usuário com esse nome.', 409);
    }
    return json({ ok: true, senha });
  }
  const mSenha = a.match(/^\/usuarios\/(\d+)\/senha$/);
  if (mSenha && metodo === 'POST') {
    const id = Number(mSenha[1]);
    // corpo opcional { senha }: o administrador define; sem corpo, o site gera
    let escolhida = '';
    try { escolhida = String(((await req.json()) as { senha?: string }).senha || '').trim(); } catch { /* sem corpo */ }
    if (escolhida && (escolhida.length < 6 || escolhida.length > 100)) return erro('A senha precisa ter entre 6 e 100 caracteres.');
    const senha = escolhida || gerarSenha();
    const salt = aleatorio(16);
    const r = await env.DB.prepare(`UPDATE usuarios SET salt = ?, hash = ?, senha_cifrada = ? WHERE id = ? AND papel != 'admin'`).bind(salt, await hashSenha(env, salt, senha), await cifrar(env, senha), id).run();
    if (!r.meta.changes) return erro('Usuário não encontrado.', 404);
    await env.DB.prepare(`DELETE FROM sessoes WHERE usuario_id = ?`).bind(id).run();
    return json({ ok: true, senha });
  }
  const mAtivo = a.match(/^\/usuarios\/(\d+)\/ativo$/);
  if (mAtivo && metodo === 'POST') {
    const b = await req.json<{ ativo: boolean }>();
    const id = Number(mAtivo[1]);
    if (id === eu.id) return erro('Você não pode desativar o seu próprio usuário.');
    await env.DB.batch([
      env.DB.prepare(`UPDATE usuarios SET ativo = ? WHERE id = ?`).bind(b.ativo ? 1 : 0, id),
      env.DB.prepare(`DELETE FROM sessoes WHERE usuario_id = ? AND ? = 0`).bind(id, b.ativo ? 1 : 0),
    ]);
    return json({ ok: true });
  }
  if (a === '/minha-senha' && metodo === 'POST') {
    const b = await req.json<{ atual: string; nova: string }>();
    b.atual = (b.atual || '').trim(); b.nova = (b.nova || '').trim();
    const u = await env.DB.prepare(`SELECT salt, hash FROM usuarios WHERE id = ?`).bind(eu.id).first<{ salt: string; hash: string }>();
    if (!u || !iguais(await hashSenha(env, u.salt, b.atual || ''), u.hash)) return erro('Senha atual incorreta.', 403);
    if ((b.nova || '').length < 8) return erro('A nova senha precisa ter pelo menos 8 caracteres.');
    const salt = aleatorio(16);
    await env.DB.prepare(`UPDATE usuarios SET salt = ?, hash = ? WHERE id = ?`).bind(salt, await hashSenha(env, salt, b.nova), eu.id).run();
    return json({ ok: true });
  }

  if (a === '/fechar-mes' && metodo === 'POST') {
    const b = await req.json<{ mes: string }>();
    if (!/^\d{4}-\d{2}$/.test(b.mes || '')) return erro('Mês inválido.');
    const pref = `fech:${b.mes}:`;
    const lista: string[] = JSON.parse((await meta(env, 'meses_fechados')) || '[]');
    const novos = [...new Set([b.mes, ...lista])].sort().reverse();
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM objetos WHERE chave LIKE ?`).bind(pref + '%'),
      env.DB.prepare(`DELETE FROM objetos_info WHERE chave LIKE ?`).bind(pref + '%'),
      env.DB.prepare(`INSERT INTO objetos (chave, parte, dados) SELECT ? || chave, parte, dados FROM objetos WHERE chave LIKE 'painel:%'`).bind(pref),
      env.DB.prepare(`INSERT INTO objetos_info (chave, versao, partes, tamanho, atualizado_em) SELECT ? || chave, versao, partes, tamanho, ? FROM objetos_info WHERE chave LIKE 'painel:%'`).bind(pref, agoraIso()),
      setMeta(env, 'meses_fechados', JSON.stringify(novos)),
    ]);
    return json({ ok: true, meses: novos });
  }

  return erro('Não encontrado.', 404);
}

function pedidoSaida(r: Record<string, unknown>) {
  return {
    id: r.id, criadoEm: r.criado_em, autorId: r.autor_id, autorNome: r.autor_nome, sup: r.sup, tipo: r.tipo,
    dados: JSON.parse(String(r.dados)), resumo: r.resumo, impacto: r.impacto ? JSON.parse(String(r.impacto)) : null,
    status: r.status, decididoEm: r.decidido_em, decididoPor: r.decidido_por, motivo: r.motivo,
  };
}

async function bloqueado(env: Env, chave: string, max: number) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM tentativas WHERE chave = ? AND ts > ?`).bind(chave, Date.now() - JANELA_TENTATIVAS_MS).first<{ n: number }>();
  return (r?.n || 0) >= max;
}
async function registrarFalha(env: Env, chave: string) {
  await env.DB.prepare(`INSERT INTO tentativas (chave, ts) VALUES (?, ?)`).bind(chave, Date.now()).run();
}

/**
 * Publicação do administrador (multipart):
 * - "manifesto": JSON { rev, carteira?: {origem, descricao, pares} | ativar?: id, objetos: string[], remover?: string[],
 *                       pedido?: {id}, pedidosCancelar?: number[] }
 * - "carteira": gzip da lista de pares (quando é uma versão nova)
 * - um arquivo por chave em objetos (gzip): painel:geral, painel:sup:<cod>, config, vendas, objetivo, catalogo, pendencias
 * Tudo é gravado numa única transação; se outra aba publicou antes (rev diferente), recusa com 409.
 */
async function publicar(req: Request, env: Env, eu: Usuario) {
  const fd = await req.formData();
  const man = JSON.parse(String(fd.get('manifesto') || '{}')) as {
    rev: number; carteira?: { origem: string; descricao: string; pares: number }; ativar?: number;
    objetos: string[]; remover?: string[]; pedido?: { id: number };
  };
  const rev = Number((await meta(env, 'rev')) || '0');
  if (man.rev !== rev) return erro('Os dados foram alterados em outra aba ou por outra pessoa. Recarregue a página e tente de novo.', 409);
  const permitido = (k: string) => /^(painel:geral|painel:sup:[\w-]{1,40}|config|vendas|objetivo|catalogo|pendencias)$/.test(k);
  const st: D1PreparedStatement[] = [];
  const versao = `${Date.now().toString(36)}${aleatorio(3)}`;
  for (const k of man.objetos || []) {
    if (!permitido(k)) return erro(`Objeto inválido: ${k}`);
    const f = fd.get(k);
    if (!f || typeof f === 'string') return erro(`Faltou o arquivo de ${k}.`);
    st.push(...gravarObjeto(env, k, new Uint8Array(await (f as File).arrayBuffer()), versao));
  }
  for (const k of man.remover || []) {
    if (!/^painel:sup:[\w-]{1,40}$/.test(k)) return erro(`Objeto inválido: ${k}`);
    st.push(env.DB.prepare(`DELETE FROM objetos WHERE chave = ?`).bind(k), env.DB.prepare(`DELETE FROM objetos_info WHERE chave = ?`).bind(k));
  }
  if (man.carteira) {
    const f = fd.get('carteira');
    if (!f || typeof f === 'string') return erro('Faltou a carteira.');
    const dados = new Uint8Array(await (f as File).arrayBuffer());
    if (dados.length > PARTE) return erro('Carteira grande demais.');
    st.push(
      env.DB.prepare(`INSERT INTO carteiras (criado_em, autor, origem, descricao, pares, dados) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(agoraIso(), eu.nome, String(man.carteira.origem).slice(0, 40), String(man.carteira.descricao).slice(0, 300), Number(man.carteira.pares) || 0, dados),
      env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('carteira_ativa', CAST(last_insert_rowid() AS TEXT))`),
      // guarda só as 60 versões mais recentes
      env.DB.prepare(`DELETE FROM carteiras WHERE id NOT IN (SELECT id FROM carteiras ORDER BY id DESC LIMIT 60)`),
    );
  } else if (man.ativar) {
    const ok = await env.DB.prepare(`SELECT 1 FROM carteiras WHERE id = ?`).bind(Number(man.ativar)).first();
    if (!ok) return erro('Versão da carteira não encontrada.', 404);
    st.push(setMeta(env, 'carteira_ativa', String(Number(man.ativar))));
  }
  if (man.pedido) {
    st.push(env.DB.prepare(`UPDATE pedidos SET status = 'aprovado', decidido_em = ?, decidido_por = ? WHERE id = ? AND status = 'aguardando'`)
      .bind(agoraIso(), eu.nome, Number(man.pedido.id)));
  }
  st.push(setMeta(env, 'rev', String(rev + 1)));
  await env.DB.batch(st);
  return json({ ok: true, rev: rev + 1, carteiraAtiva: Number((await meta(env, 'carteira_ativa')) || 0) || null });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        // proteção contra envio de formulário de outro site
        const origem = req.headers.get('origin');
        if (origem && origem !== url.origin) return erro('Origem não permitida.', 403);
      }
      await garantirEsquema(env.DB);
      return await api(req, env, url);
    } catch (e) {
      console.error(e);
      return erro('Erro no servidor. Tente de novo em instantes.', 500);
    }
  },
} satisfies ExportedHandler<Env>;
