import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Copy, Minus, Package, Plus, Send, Share2, Store, Timer, Trash2, UserPlus, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { Av, Chip, Sheet, Switch, btn, btn2, card, inp, useConfirm, useToast } from '../ui';
import { compartilhar, copiarTexto, haptic } from '../lib/native';

export const PAPEIS = { balcao: 'Balcão', producao: 'Produção' };

export const horaFmt = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
export const diaHoraFmt = (iso) => (iso
  ? new Date(iso).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : '');

export function TempoPedido({ o, cliente = false }) {
  if (o?.encomenda && o?.para_quando) {
    return (
      <p className="mt-1 text-xs rounded-lg bg-purple-50 text-purple-800 px-2 py-1 flex items-center gap-1.5">
        <Package size={13} />Encomenda para <b>{diaHoraFmt(o.para_quando)}</b>
      </p>
    );
  }
  if (!o?.pronto_em || !['novo', 'preparando'].includes(o.status)) return null;
  const atrasado = new Date(o.pronto_em).getTime() < Date.now();
  return (
    <p className={`mt-1 text-xs rounded-lg px-2 py-1 flex items-center gap-1.5 ${atrasado ? 'bg-amber-50 text-amber-800' : 'bg-stone-50 text-stone-600'}`}>
      <Timer size={13} />
      {cliente
        ? <>Fica pronto por volta das <b>{horaFmt(o.pronto_em)}</b></>
        : <>{atrasado ? 'Passou do horário previsto' : 'Previsto para'} <b>{horaFmt(o.pronto_em)}</b></>}
    </p>
  );
}

const PRONTAS = [
  'Seu pedido está pronto, pode vir buscar!',
  'Acabou um item do seu pedido. Quer trocar por outro?',
  'Seu pedido vai atrasar uns minutinhos.',
  'Recebemos sua encomenda, está confirmada!',
];

export function MsgPedido({ pedidoId, de, aberto: abertoIni = false }) {
  const { user } = useAuth();
  const say = useToast();
  const [lista, setLista] = useState(null);
  const [txt, setTxt] = useState('');
  const [aberto, setAberto] = useState(abertoIni);
  const [busy, setBusy] = useState(false);
  const fim = useRef(null);

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('pedido_msgs').select('id, de, txt, created_at')
      .eq('pedido_id', pedidoId).order('created_at').limit(50);
    if (data) setLista(data);
  }, [pedidoId]);

  useEffect(() => {
    if (!user) return undefined;
    carregar();
    const ch = supabase.channel(`msgs-${pedidoId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pedido_msgs', filter: `pedido_id=eq.${pedidoId}` }, () => carregar())
      .subscribe();
    const t = setInterval(carregar, 20000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [pedidoId, carregar, user]);

  useEffect(() => { if (aberto) fim.current?.scrollIntoView({ block: 'nearest' }); }, [lista, aberto]);

  if (!user) return null;
  const n = lista?.length || 0;
  const doOutro = (lista || []).filter((m) => m.de !== de).length;

  const enviar = async (texto) => {
    const t = String(texto || '').trim();
    if (!t) return;
    setBusy(true);
    const { error } = await supabase.from('pedido_msgs').insert({ pedido_id: pedidoId, de, autor: user.id, txt: t.slice(0, 300) });
    setBusy(false);
    if (error) return say('Não foi possível mandar a mensagem.', 'erro');
    haptic();
    setTxt('');
    carregar();
    supabase.functions.invoke('send-push', { body: { evento: 'msg_pedido', pedido_id: pedidoId } }).catch(() => {});
  };

  if (!aberto) {
    if (de === 'cliente' && n === 0) return null;
    return (
      <button onClick={() => setAberto(true)} className="mt-2 text-xs font-semibold text-red-700 flex items-center gap-1">
        {de === 'pani' ? 'Mandar mensagem ao cliente' : 'Mensagens da padaria'}{doOutro > 0 && <span className="bg-red-600 text-white rounded-full px-1.5">{doOutro}</span>}
        <ChevronRight size={14} />
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-lg border border-stone-200 p-2 flex flex-col gap-2">
      <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
        {n === 0 && <p className="text-xs text-stone-400">Nenhuma mensagem ainda.</p>}
        {(lista || []).map((m) => (
          <div key={m.id} className={`text-xs rounded-lg px-2 py-1.5 max-w-[85%] ${m.de === de ? 'self-end bg-red-600 text-white' : 'self-start bg-stone-100'}`}>
            {m.txt}
            <span className={`block text-[10px] ${m.de === de ? 'text-red-100' : 'text-stone-400'}`}>{horaFmt(m.created_at)}</span>
          </div>
        ))}
        <span ref={fim} />
      </div>
      {de === 'pani' && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {PRONTAS.map((t) => (
            <button key={t} disabled={busy} onClick={() => enviar(t)} className="shrink-0 text-[11px] border border-stone-300 rounded-full px-2.5 py-1">{t}</button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input className={`${inp} !py-2 text-sm`} maxLength={300} value={txt} onChange={(e) => setTxt(e.target.value)}
          placeholder={de === 'pani' ? 'Escrever para o cliente…' : 'Responder à padaria…'}
          onKeyDown={(e) => { if (e.key === 'Enter') enviar(txt); }} />
        <button onClick={() => enviar(txt)} disabled={busy || !txt.trim()} aria-label="Enviar" className={btn}><Send size={16} /></button>
      </div>
    </div>
  );
}

export function EstoqueItem({ it, salvar }) {
  const [qtd, setQtd] = useState(it.estoque ?? '');
  useEffect(() => { setQtd(it.estoque ?? ''); }, [it.estoque]);
  const gravarQtd = () => {
    const v = String(qtd).trim() === '' ? null : Math.max(0, Math.min(9999, parseInt(qtd, 10) || 0));
    if (v === (it.estoque ?? null)) return;
    salvar(it, { estoque: v, esgotado: v === 0 ? true : v == null ? it.esgotado : false });
  };
  return (
    <div className="flex items-center gap-2 text-xs">
      <button onClick={() => salvar(it, { esgotado: !it.esgotado, estoque: it.esgotado ? it.estoque : 0 })}
        className={`rounded-full px-3 py-1.5 font-semibold border ${it.esgotado ? 'bg-stone-900 text-white border-stone-900' : 'border-red-300 text-red-700'}`}>
        {it.esgotado ? 'Esgotado · reabrir' : 'Esgotou'}
      </button>
      {it.unidade !== 'kg' && (
        <label className="flex items-center gap-1 text-stone-500">Restam
          <input className="w-14 border border-stone-300 rounded-lg px-2 py-1 text-sm" inputMode="numeric" value={qtd}
            onChange={(e) => setQtd(e.target.value.replace(/\D/g, ''))} onBlur={gravarQtd} placeholder="—" />
        </label>
      )}
    </div>
  );
}

export function EquipeAdm({ p, patch }) {
  const say = useToast();
  const confirmar = useConfirm();
  const [lista, setLista] = useState(null);

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('equipe').select('*').eq('pani_id', p.id).order('created_at');
    setLista(data || []);
  }, [p.id]);
  useEffect(() => { carregar(); }, [carregar]);

  const muda = async (e, d) => {
    const { error } = await supabase.from('equipe').update(d).eq('id', e.id);
    if (error) return say('Não foi possível salvar.', 'erro');
    haptic(); carregar();
  };
  const remover = async (e) => {
    if (!(await confirmar(`${e.nome || 'Essa pessoa'} deixa de ver os pedidos da sua panificadora.`, { titulo: 'Tirar da equipe?', ok: 'Tirar' }))) return;
    await supabase.from('equipe').delete().eq('id', e.id);
    carregar();
  };
  const copiar = async () => {
    if (await copiarTexto(p.codigo_equipe)) say('Código copiado');
  };
  const mandar = async () => {
    const r = await compartilhar({
      title: `Equipe ${p.nome}`,
      text: `Padeiro da ${p.nome}: baixe o AppPani, crie sua conta, vá em Ajustes > Sou padeiro e digite o código ${p.codigo_equipe}.`,
    });
    if (r === 'copiado') say('Convite copiado');
  };

  const pend = (lista || []).filter((e) => !e.aprovado);
  const ok = (lista || []).filter((e) => e.aprovado);

  return (
    <div className={`${card} text-sm flex flex-col gap-3`}>
      <div className="flex items-center gap-3">
        <Users size={18} className="text-stone-500 shrink-0" />
        <div className="flex-1">
          <b>Padeiros</b>
          <div className="text-xs text-stone-500">Padeiros veem as encomendas, mandam a foto do que saiu do forno e avisam os clientes. O balcão usa esta mesma tela da panificadora.</div>
        </div>
      </div>
      <div className="rounded-xl bg-stone-50 p-3 flex items-center gap-2">
        <div className="flex-1">
          <div className="text-[11px] text-stone-500">Código da sua panificadora</div>
          <div className="font-mono text-xl font-bold tracking-widest" data-selecionavel>{p.codigo_equipe}</div>
        </div>
        <button onClick={copiar} aria-label="Copiar código" className={btn2}><Copy size={16} /></button>
        <button onClick={mandar} aria-label="Mandar convite" className={btn2}><Share2 size={16} /></button>
      </div>

      {pend.length > 0 && (
        <div className="flex flex-col gap-2">
          <b className="text-xs text-amber-700">Pedindo para entrar ({pend.length})</b>
          {pend.map((e) => (
            <div key={e.id} className="flex items-center gap-2">
              <span className="flex-1 truncate">{e.nome || 'Sem nome'}</span>
              <button onClick={() => muda(e, { aprovado: true })} className={`${btn} !py-1.5 !min-h-0 flex items-center gap-1`}><Check size={14} />Aprovar</button>
              <button onClick={() => remover(e)} aria-label="Recusar" className="p-2 text-stone-400"><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
      )}

      {ok.map((e) => (
        <div key={e.id} className="flex items-center gap-2">
          <span className="flex-1 truncate">{e.nome || 'Sem nome'}</span>
          <button onClick={() => remover(e)} aria-label="Tirar da equipe" className="p-2 text-stone-400"><Trash2 size={16} /></button>
        </div>
      ))}
      {lista && !lista.length && <p className="text-xs text-stone-400">Nenhum padeiro ainda. Mande o código para eles.</p>}

      {patch && (
        <div className="border-t border-stone-100 pt-3 flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <Store size={18} className="text-stone-500 shrink-0" />
            <div className="flex-1"><b>Entrega em casa</b><div className="text-xs text-stone-500">{p.entrega ? 'Ligada: o cliente escolhe entrega ou retirada.' : 'Desligada: só dá para pedir e retirar no balcão.'}</div></div>
            <Switch on={Boolean(p.entrega)} set={(v) => patch({ entrega: v }, v ? 'Entrega ligada' : 'Agora só retirada no balcão')} label="Entrega em casa" />
          </div>
          <div className="flex items-center gap-3">
            <Package size={18} className="text-stone-500 shrink-0" />
            <div className="flex-1"><b>Encomendas</b><div className="text-xs text-stone-500">Cliente encomenda de amanhã até 15 dias. Três dias antes a equipe começa a receber lembrete de manhã e à tarde, e de novo duas horas antes.</div></div>
            <Switch on={Boolean(p.encomendas)} set={(v) => patch({ encomendas: v }, v ? 'Encomendas ligadas' : 'Encomendas desligadas')} label="Encomendas" />
          </div>
        </div>
      )}
    </div>
  );
}

export function EntrarEquipe({ abrirEquipe }) {
  const say = useToast();
  const [lista, setLista] = useState(null);
  const [codigo, setCodigo] = useState('');
  const [busy, setBusy] = useState(false);

  const carregar = useCallback(async () => {
    const { data } = await supabase.rpc('minha_equipe');
    setLista(data || []);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const entrar = async () => {
    if (codigo.trim().length < 4) return say('Digite o código que a panificadora te passou.', 'erro');
    setBusy(true);
    const { data, error } = await supabase.rpc('entrar_equipe', { p_codigo: codigo.trim(), p_papel: 'producao' });
    setBusy(false);
    if (error) return say(error.message || 'Não foi possível entrar.', 'erro');
    haptic('sucesso');
    setCodigo('');
    say(`Pedido enviado para ${data?.nome || 'a panificadora'}. Assim que aprovarem, a tela da equipe aparece.`);
    carregar();
  };
  const sair = async (e) => {
    await supabase.from('equipe').delete().eq('id', e.id);
    carregar();
  };

  const aprovada = (lista || []).find((e) => e.aprovado);

  return (
    <div className={`${card} text-sm flex flex-col gap-2`}>
      <div className="flex items-center gap-2 font-semibold"><UserPlus size={16} />Sou padeiro</div>
      {(lista || []).map((e) => (
        <div key={e.id} className="flex items-center gap-2">
          <Av src={e.pani?.foto_url} emoji={e.pani?.emoji} size={32} />
          <span className="flex-1 truncate">{e.pani?.nome}</span>
          {e.aprovado ? <span className="text-xs text-green-700 font-semibold">Aprovado</span> : <span className="text-xs text-amber-700">Aguardando</span>}
          <button onClick={() => sair(e)} aria-label="Sair da equipe" className="p-1.5 text-stone-400"><Trash2 size={15} /></button>
        </div>
      ))}
      {aprovada && abrirEquipe && <button onClick={abrirEquipe} className={btn}>Abrir tela do padeiro</button>}
      <p className="text-xs text-stone-500">Trabalha na produção de uma padaria? Digite o código que a panificadora te passou. Ela precisa aprovar.</p>
      <div className="flex gap-2">
        <input className={`${inp} font-mono uppercase tracking-widest`} maxLength={8} value={codigo}
          onChange={(e) => setCodigo(e.target.value.toUpperCase())} placeholder="Código" autoCapitalize="characters" />
        <button onClick={entrar} disabled={busy} className={btn}>{busy ? '…' : 'Entrar'}</button>
      </div>
    </div>
  );
}

export function useMinhaEquipe(uid) {
  const [lista, setLista] = useState(null);
  const carregar = useCallback(async () => {
    if (!uid) return;
    const { data } = await supabase.rpc('minha_equipe');
    setLista(data || []);
  }, [uid]);
  useEffect(() => { carregar(); }, [carregar]);
  return { lista, carregar, aprovada: (lista || []).find((e) => e.aprovado) || null };
}

const amanhaISO = (dias = 1) => {
  const d = new Date(); d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function SheetLancarEncomenda({ pid, fechar, feito }) {
  const say = useToast();
  const [f, setF] = useState({ cliente: '', telefone: '', dia: amanhaISO(1), hora: '08:00', obs: '', total: '', retirada: true, endereco: '' });
  const [itens, setItens] = useState([{ nome: '', qtd: 1 }]);
  const [menu, setMenu] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('cardapio_itens').select('nome').eq('pani_id', pid).eq('ativo', true).order('nome')
      .then(({ data }) => setMenu([...new Set((data || []).map((i) => i.nome))]));
  }, [pid]);

  const mudaItem = (k, d) => setItens((l) => l.map((x, i) => (i === k ? { ...x, ...d } : x)));
  const salvar = async () => {
    const [h, m] = String(f.hora || '').split(':').map((x) => parseInt(x, 10));
    const [a, mes, dia] = String(f.dia || '').split('-').map((x) => parseInt(x, 10));
    if (!a || Number.isNaN(h)) return say('Escolha o dia e a hora.', 'erro');
    const para = new Date(a, mes - 1, dia, h, m || 0, 0, 0);
    const lista = itens.filter((i) => i.nome.trim());
    if (!lista.length) return say('Coloque pelo menos um item.', 'erro');
    const total = String(f.total).trim() ? parseFloat(String(f.total).replace(',', '.')) : null;
    setBusy(true);
    const { data, error } = await supabase.rpc('lancar_encomenda', {
      p_pani: pid, p_cliente: f.cliente, p_telefone: f.telefone, p_para: para.toISOString(),
      p_itens: lista.map((i) => ({ nome: i.nome.trim(), qtd: Number(i.qtd) || 1 })), p_obs: f.obs,
      p_total: Number.isFinite(total) ? total : null, p_retirada: f.retirada, p_endereco: f.retirada ? null : f.endereco,
    });
    setBusy(false);
    if (error) return say(error.message || 'Não foi possível lançar a encomenda.', 'erro');
    supabase.functions.invoke('send-push', { body: { evento: 'pedido', pedido_id: data.id } }).catch(() => {});
    haptic('sucesso');
    say('Encomenda lançada! A produção já foi avisada.');
    feito?.();
    fechar();
  };

  return (
    <Sheet aberto fechar={fechar} titulo="Lançar encomenda">
      <div className="flex flex-col gap-2">
        <input className={inp} maxLength={60} placeholder="Nome do cliente *" value={f.cliente} onChange={(e) => setF({ ...f, cliente: e.target.value })} />
        <input className={inp} type="tel" inputMode="tel" maxLength={20} placeholder="Telefone (opcional)" value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} />
        <div className="flex gap-2">
          <input type="date" className={inp} min={amanhaISO(0)} value={f.dia} onChange={(e) => setF({ ...f, dia: e.target.value })} aria-label="Dia" />
          <input type="time" className={`${inp} !w-32`} value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} aria-label="Hora" />
        </div>
        <b className="text-sm mt-1">Itens</b>
        <datalist id="itens-cardapio">{menu.map((n) => <option key={n} value={n} />)}</datalist>
        {itens.map((it, k) => (
          <div key={k} className="flex gap-2 items-center">
            <input className={inp} list="itens-cardapio" maxLength={60} placeholder="Ex.: Bolo de cenoura" value={it.nome} onChange={(e) => mudaItem(k, { nome: e.target.value })} />
            <span className="flex items-center gap-1 border border-stone-300 rounded-full px-1.5 py-1 shrink-0">
              <button type="button" onClick={() => mudaItem(k, { qtd: Math.max(1, it.qtd - 1) })} aria-label="Menos" className="p-1"><Minus size={14} /></button>
              <input className="w-10 text-center text-sm" inputMode="numeric" value={it.qtd} onChange={(e) => mudaItem(k, { qtd: e.target.value.replace(/\D/g, '') })} />
              <button type="button" onClick={() => mudaItem(k, { qtd: (Number(it.qtd) || 0) + 1 })} aria-label="Mais" className="p-1"><Plus size={14} /></button>
            </span>
            {itens.length > 1 && <button type="button" onClick={() => setItens((l) => l.filter((_, i) => i !== k))} aria-label="Tirar item" className="p-1 text-stone-400"><Trash2 size={15} /></button>}
          </div>
        ))}
        <button type="button" onClick={() => setItens((l) => [...l, { nome: '', qtd: 1 }])} className="text-sm font-semibold text-red-700 self-start flex items-center gap-1"><Plus size={14} />Mais um item</button>
        <div className="grid grid-cols-2 gap-2">
          {[[true, 'Retira no balcão'], [false, 'Entregar']].map(([v, l]) => <Chip key={l} on={f.retirada === v} onClick={() => setF({ ...f, retirada: v })}>{l}</Chip>)}
        </div>
        {!f.retirada && <input className={inp} maxLength={300} placeholder="Endereço de entrega *" value={f.endereco} onChange={(e) => setF({ ...f, endereco: e.target.value })} />}
        <input className={inp} inputMode="decimal" placeholder="Valor total (opcional)" value={f.total} onChange={(e) => setF({ ...f, total: e.target.value })} />
        <input className={inp} maxLength={300} placeholder="Observações (ex.: escrever Parabéns Ana)" value={f.obs} onChange={(e) => setF({ ...f, obs: e.target.value })} />
        <button onClick={salvar} disabled={busy} className={`${btn} mt-1`}>{busy ? 'Lançando…' : 'Lançar encomenda'}</button>
        <button onClick={fechar} className={btn2}>Cancelar</button>
      </div>
    </Sheet>
  );
}

export function ChegouDoFundo({ pid }) {
  const say = useToast();
  const [pend, setPend] = useState([]);
  const [prontos, setProntos] = useState([]);
  const [precos, setPrecos] = useState({});
  const [mesmo, setMesmo] = useState({});

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('cardapio_itens').select('*').eq('pani_id', pid).eq('tipo', 'balcao').eq('ativo', true)
      .order('created_at', { ascending: false }).limit(200);
    const l = data || [];
    setPend(l.filter((i) => i.preco == null && i.enviado_por));
    setProntos(l.filter((i) => i.preco != null));
  }, [pid]);

  useEffect(() => {
    carregar();
    const ch = supabase.channel(`fundo-${pid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cardapio_itens', filter: `pani_id=eq.${pid}` }, () => carregar())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [pid, carregar]);

  if (!pend.length) return null;

  const darPreco = async (it) => {
    const v = parseFloat(String(precos[it.id] || '').replace(',', '.'));
    if (!(v > 0 && v < 10000)) return say('Digite um preço válido.', 'erro');
    const { error } = await supabase.from('cardapio_itens').update({ preco: v }).eq('id', it.id);
    if (error) return say('Não foi possível salvar.', 'erro');
    haptic('sucesso'); carregar();
  };
  const juntar = async (it) => {
    const alvo = mesmo[it.id];
    if (!alvo) return;
    const { error } = await supabase.rpc('renovar_item', { p_novo: it.id, p_existente: alvo });
    if (error) return say(error.message || 'Não foi possível juntar.', 'erro');
    haptic('sucesso'); say('Pronto! Foto e quantidade novas, com o mesmo preço.'); carregar();
  };

  return (
    <div className={`${card} border-amber-300 bg-amber-50/40 flex flex-col gap-3`}>
      <b className="text-sm">Chegou do fundo ({pend.length})</b>
      {pend.map((it) => {
        const parecidos = prontos.filter((x) => x.cat === it.cat && x.unidade === it.unidade);
        return (
          <div key={it.id} className="flex flex-col gap-2 border-t border-amber-200 pt-2 first:border-0 first:pt-0">
            <div className="flex items-center gap-2">
              {it.img_url ? <img src={it.img_url} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" /> : null}
              <div className="flex-1 min-w-0 text-sm">
                <div className="font-semibold truncate">{it.nome}</div>
                <div className="text-xs text-stone-500">{it.unidade === 'kg' ? 'Por quilo' : `${it.estoque ?? '?'} unidades`}</div>
              </div>
            </div>
            {parecidos.length > 0 && (
              <div className="flex gap-2">
                <select className={`${inp} !py-2 text-sm`} value={mesmo[it.id] || ''} onChange={(e) => setMesmo({ ...mesmo, [it.id]: e.target.value })}>
                  <option value="">É um produto que já tem?</option>
                  {parecidos.map((x) => <option key={x.id} value={x.id}>{x.nome} · R$ {Number(x.preco).toFixed(2).replace('.', ',')}</option>)}
                </select>
                <button onClick={() => juntar(it)} disabled={!mesmo[it.id]} className={btn}>Usar</button>
              </div>
            )}
            <div className="flex gap-2 items-center">
              <input className={`${inp} !py-2`} inputMode="decimal" placeholder={it.unidade === 'kg' ? 'Preço do quilo (R$)' : 'Preço da unidade (R$)'}
                value={precos[it.id] || ''} onChange={(e) => setPrecos({ ...precos, [it.id]: e.target.value })} />
              <button onClick={() => darPreco(it)} className={btn}>Colocar preço</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
