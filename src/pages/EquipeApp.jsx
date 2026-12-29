import { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, LogOut, Package } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { FotoBtn, Logo, NavBtn, Pic, Segmento, Shell, Spinner, Switch, Vazio, btn, card, inp, useToast } from '../ui';
import { ABERTOS, PROXIMO, STATUS, avisarStatus, codigo, fluxo } from '../lib/pedidos';
import { precoFmt, qtdFmt, tempo } from '../lib/util';
import { haptic } from '../lib/native';
import { useRevalidar } from '../lib/hooks';
import { TempoPedido, diaHoraFmt } from '../components/Equipe';

const CATS = { pao: '🥖 Pão', salgado: '🥟 Salgado', doce: '🍰 Doce' };

function Encomenda({ o, mudar }) {
  const prox = PROXIMO[fluxo(o)]?.[o.status];
  const st = STATUS[o.status] || { txt: o.status, cor: 'bg-stone-100 text-stone-600' };
  return (
    <div className={`${card} text-sm border-purple-200`}>
      <div className="flex items-center justify-between gap-2">
        <b className="flex items-center gap-1.5"><Package size={16} className="text-purple-700" />{o.cliente || 'Encomenda'}
          <span className="text-stone-400 font-normal text-xs">#{codigo(o.id)}</span></b>
        <span className={`text-xs font-semibold rounded-full px-2 py-0.5 ${st.cor}`}>{st.txt}</span>
      </div>
      <TempoPedido o={o} />
      <ul className="mt-2">
        {(o.itens || []).map((i, k) => <li key={k}><b>{qtdFmt(i)}</b> {i.nome}</li>)}
      </ul>
      {o.obs && <p className="mt-1 text-xs bg-yellow-50 rounded px-2 py-1">Obs.: {o.obs}</p>}
      <div className="text-[11px] text-stone-400 mt-1">Feita {tempo(o.created_at)}</div>
      {prox && <button onClick={() => mudar(o, prox[0])} className={`${btn} w-full mt-3`}>{prox[1]}</button>}
    </div>
  );
}

function SaiuDoForno({ pid }) {
  const { user } = useAuth();
  const say = useToast();
  const [novo, setNovo] = useState({ nome: '', cat: 'pao', unidade: 'un', img_url: null, qtd: '', avisar: true });
  const [enviados, setEnviados] = useState(null);
  const [busy, setBusy] = useState(false);

  const carregar = useCallback(async () => {
    const desde = new Date(Date.now() - 24 * 3600000).toISOString();
    const { data } = await supabase.from('cardapio_itens').select('id, nome, preco, unidade, img_url, created_at')
      .eq('pani_id', pid).eq('enviado_por', user.id).gte('created_at', desde).order('created_at', { ascending: false }).limit(30);
    setEnviados(data || []);
  }, [pid, user.id]);
  useEffect(() => { carregar(); }, [carregar]);

  const enviar = async () => {
    if (novo.nome.trim().length < 2) return say('Escreva o nome do produto.', 'erro');
    if (!novo.img_url) return say('Tire a foto do produto.', 'erro');
    const qtd = String(novo.qtd).trim() === '' ? null : Math.min(9999, parseInt(novo.qtd, 10) || 0);
    setBusy(true);
    const { error } = await supabase.from('cardapio_itens').insert({
      pani_id: pid, tipo: 'balcao', nome: novo.nome.trim().slice(0, 60), cat: novo.cat, unidade: novo.unidade,
      img_url: novo.img_url, ativo: true, preco: null, enviado_por: user.id,
      estoque: novo.unidade === 'kg' ? null : qtd,
    });
    if (error) { setBusy(false); return say('Não foi possível enviar o produto.', 'erro'); }
    let avisou = false;
    if (novo.avisar) {
      const { data: f } = await supabase.from('fornadas').insert({
        pani_id: pid, cat: novo.cat, feed: true, img_url: novo.img_url, itens: [novo.nome.trim()],
      }).select('id').single();
      if (f?.id) {
        const r = await supabase.functions.invoke('send-push', { body: { fornada_id: f.id } });
        avisou = !r.error;
      }
    }
    setBusy(false);
    haptic('sucesso');
    say(avisou ? 'Enviado! Os clientes já foram avisados que saiu.' : 'Enviado para o balcão colocar o preço.');
    setNovo({ nome: '', cat: novo.cat, unidade: 'un', img_url: null, qtd: '', avisar: novo.avisar });
    carregar();
  };

  return (
    <div className="p-3 flex flex-col gap-3">
      <div className={`${card} flex flex-col gap-2`}>
        <b className="text-sm flex items-center gap-1.5"><Flame size={16} className="text-red-600" />Saiu do forno</b>
        <FotoBtn img={novo.img_url} onUrl={(u) => setNovo({ ...novo, img_url: u })} label="Tirar foto do produto" />
        <input className={inp} maxLength={60} placeholder="Nome (ex.: Cueca virada)" value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} />
        <Segmento valor={novo.cat} mudar={(v) => v && setNovo({ ...novo, cat: v })} opcoes={Object.entries(CATS)} />
        <div className="flex gap-2 items-center">
          <Segmento valor={novo.unidade} mudar={(v) => v && setNovo({ ...novo, unidade: v })} opcoes={[['un', 'Unidade'], ['kg', 'Quilo']]} />
          {novo.unidade === 'un' && (
            <input className={`${inp} !w-28`} inputMode="numeric" placeholder="Quantos?" value={novo.qtd}
              onChange={(e) => setNovo({ ...novo, qtd: e.target.value.replace(/\D/g, '') })} />
          )}
        </div>
        <label className="flex items-center gap-3 text-sm">
          <span className="flex-1">Avisar os clientes que saiu</span>
          <Switch on={novo.avisar} set={(v) => setNovo({ ...novo, avisar: v })} label="Avisar os clientes" />
        </label>
        <button onClick={enviar} disabled={busy} className={btn}>{busy ? 'Enviando…' : 'Mandar para o balcão'}</button>
      </div>

      <b className="text-sm">Mandados nas últimas 24 horas</b>
      {enviados === null ? <Spinner /> : !enviados.length ? <Vazio t="Nada ainda hoje." /> : enviados.map((it) => (
        <div key={it.id} className="flex items-center gap-2 text-sm">
          <div className="w-10 h-10 shrink-0 rounded-lg overflow-hidden"><Pic src={it.img_url} emoji="🥖" cls="h-full !text-xl" /></div>
          <span className="flex-1 truncate">{it.nome}</span>
          <span className="text-xs text-stone-500">{it.preco == null ? 'No balcão, sem preço' : precoFmt(it.preco, it.unidade)}</span>
        </div>
      ))}
    </div>
  );
}

export default function EquipeApp({ membro, virarCliente }) {
  const { signOut } = useAuth();
  const say = useToast();
  const pid = membro.pani_id;
  const [tab, setTab] = useState('encomendas');
  const [lista, setLista] = useState(null);
  const scroll = useRef(null);

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('pedidos').select('*').eq('pani_id', pid).eq('encomenda', true)
      .in('status', ABERTOS).order('para_quando');
    if (data) setLista(data);
  }, [pid]);

  useEffect(() => {
    carregar();
    const ch = supabase.channel(`padeiro-${pid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos', filter: `pani_id=eq.${pid}` }, () => carregar())
      .subscribe();
    const t = setInterval(carregar, 30000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [pid, carregar]);
  useRevalidar(carregar, 15000);
  useEffect(() => { scroll.current?.scrollTo({ top: 0 }); }, [tab]);

  const mudar = async (o, status) => {
    const { error } = await supabase.from('pedidos').update({ status }).eq('id', o.id);
    if (error) return say('Não foi possível atualizar.', 'erro');
    haptic(); avisarStatus(o); carregar();
  };

  const T = [['encomendas', 'Encomendas', Package], ['forno', 'Saiu do forno', Flame]];

  return (
    <Shell scrollRef={scroll}
      top={<><Logo size="text-xl" /><span className="text-xs text-stone-500 truncate flex-1">{membro.pani?.nome} · Padeiro</span>
        <button onClick={virarCliente} className="text-xs font-semibold text-stone-600 border border-stone-300 rounded-full px-2 py-1">Modo cliente</button>
        <button onClick={signOut} aria-label="Sair" className="p-1.5 text-stone-500"><LogOut size={16} /></button></>}
      nav={T.map(([k, l, I]) => (
        <NavBtn key={k} icon={I} label={l} on={tab === k} click={() => setTab(k)} badge={k === 'encomendas' ? (lista || []).length : 0} />
      ))}>
      {tab === 'forno' ? <SaiuDoForno pid={pid} />
        : lista === null ? <Spinner />
        : (
          <div className="p-3 flex flex-col gap-3">
            {lista.length > 0 && <p className="text-xs rounded-lg bg-purple-50 text-purple-800 px-3 py-2">Próxima: <b>{diaHoraFmt(lista[0].para_quando)}</b></p>}
            {!lista.length && <Vazio t="Nenhuma encomenda por enquanto. Quando chegar, seu celular avisa." />}
            {lista.map((o) => <Encomenda key={o.id} o={o} mudar={mudar} />)}
          </div>
        )}
    </Shell>
  );
}
