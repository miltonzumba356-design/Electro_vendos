import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { vendasService } from '@/services/vendas'
import { produtosService } from '@/services/produtos'
import { clientesService } from '@/services/clientes'
import { dividasService } from '@/services/dividas'
import { relatoriosService } from '@/services/relatorios'
import { useAuth } from '@/contexts/AuthContext'
import type {
  VendaResponse,
  ProdutoResponse,
  ClienteResponse,
  ItemVendaInput,
  VendaCreate,
  DividaCheckResponse,
  DividaResponse,
  ExtratoCliente,
  MoedaPagamento,
} from '@/types'
import { MOEDAS_PAGAMENTO } from '@/types'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Label } from '@/app/components/ui/label'
import { Badge } from '@/app/components/ui/badge'
import { Checkbox } from '@/app/components/ui/checkbox'
import { Alert, AlertTitle, AlertDescription } from '@/app/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/app/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/app/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/app/components/ui/alert-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/app/components/ui/select'
import { Combobox } from '@/app/components/ui/combobox'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Separator } from '@/app/components/ui/separator'
import { TablePagination } from '@/app/components/ui/table-pagination'
import { usePagination } from '@/lib/usePagination'
import { Plus, Eye, Trash2, Search, Printer, AlertTriangle, Wallet, MessageCircle, X, FileSignature, FileDown, History, XCircle } from 'lucide-react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { imprimirVenda, visualizarVenda, partilharVendaWhatsapp, partilharPagamentoDividaWhatsapp, referenciaVenda, lerFormatoFactura, guardarFormatoFactura } from '@/lib/recibo'
import type { FormatoFolha } from '@/lib/recibo'
import { exportTablePdf, getTablePdfBlob, formatPeriodoPdf } from '@/lib/pdf'
import { partilharArquivoOuTexto } from '@/lib/share'
import { NotaEntregaDialog } from '@/app/components/NotaEntregaDialog'
import type { NotaEntregaOrigem } from '@/app/components/NotaEntregaDialog'
import PrestacoesPage from '@/app/pages/PrestacoesPage'

function formatKz(value: number) {
  return new Intl.NumberFormat('pt-AO', {
    style: 'currency',
    currency: 'AOA',
    maximumFractionDigits: 0,
  }).format(value)
}

interface ItemForm {
  produto_id: string
  quantidade: number
}

// Folha da factura (A4/A5). `compacto` mostra só "A4"/"A5" — usado no
// cabeçalho do diálogo de detalhes, onde não há espaço para a legenda inteira.
function FormatoFacturaSelect({
  value, onChange, t, className = 'w-full', compacto = false,
}: {
  value: FormatoFolha
  onChange: (formato: FormatoFolha) => void
  t: TFunction
  className?: string
  compacto?: boolean
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as FormatoFolha)}>
      <SelectTrigger className={className} aria-label={t('deliveryNotes.fieldFormat')}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="a4">{compacto ? 'A4' : t('deliveryNotes.formatA4')}</SelectItem>
        <SelectItem value="a5">{compacto ? 'A5' : t('deliveryNotes.formatA5')}</SelectItem>
      </SelectContent>
    </Select>
  )
}

/* ── Tab: Vendas ──────────────────────────────────────────────── */
function VendasTab({ t }: { t: TFunction }) {
  const { isGestor } = useAuth()
  const [vendas, setVendas] = useState<VendaResponse[]>([])
  const [produtos, setProdutos] = useState<ProdutoResponse[]>([])
  const [clientes, setClientes] = useState<ClienteResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const [novaVendaOpen, setNovaVendaOpen] = useState(false)
  const [detalhesVenda, setDetalhesVenda] = useState<VendaResponse | null>(null)
  const [vendaConcluida, setVendaConcluida] = useState<{
    venda: VendaResponse; telefone: string | null; dividaAnterior: number
  } | null>(null)
  const [detalhesDividaAnterior, setDetalhesDividaAnterior] = useState(0)
  const [notaEntregaOrigem, setNotaEntregaOrigem] = useState<NotaEntregaOrigem | null>(null)
  const [formatoFactura, setFormatoFactura] = useState<FormatoFolha>(lerFormatoFactura)
  const [cancelarVendaAlvo, setCancelarVendaAlvo] = useState<VendaResponse | null>(null)
  const [cancelando, setCancelando] = useState(false)
  const [sharingPdf, setSharingPdf] = useState(false)

  const [clienteMode, setClienteMode] = useState<'existente' | 'novo' | 'nenhum'>('nenhum')
  const [clienteId, setClienteId] = useState('')
  const [novoClienteNome, setNovoClienteNome] = useState('')
  const [novoClienteTelefone, setNovoClienteTelefone] = useState('')
  const [itens, setItens] = useState<ItemForm[]>([{ produto_id: '', quantidade: 1 }])
  const [credito, setCredito] = useState(false)
  const [descontoPercentual, setDescontoPercentual] = useState('')
  const [valorFinalDesejado, setValorFinalDesejado] = useState('')
  const [saving, setSaving] = useState(false)

  const [dividaCheck, setDividaCheck] = useState<DividaCheckResponse | null>(null)
  const [confirmarDivida, setConfirmarDivida] = useState(false)
  const [descontoDivida, setDescontoDivida] = useState('')

  async function load() {
    try {
      const [v, p, c] = await Promise.allSettled([
        vendasService.listar(),
        produtosService.listar(),
        clientesService.listar(),
      ])
      if (v.status === 'fulfilled') setVendas(v.value)
      if (p.status === 'fulfilled') setProdutos(p.value)
      if (c.status === 'fulfilled') setClientes(c.value)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('sales.toasts.loadError'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  useEffect(() => {
    if (clienteMode === 'existente' && clienteId) {
      dividasService.verificarCliente(clienteId)
        .then(setDividaCheck)
        .catch(() => setDividaCheck(null))
    } else {
      setDividaCheck(null)
    }
    setConfirmarDivida(false)
    setDescontoDivida('')
  }, [clienteMode, clienteId])

  // Dívida do cliente já existente antes desta venda (para incluir no recibo
  // partilhado) — exclui a própria dívida gerada por esta venda, se houver,
  // para não contar o mesmo valor duas vezes.
  useEffect(() => {
    if (!detalhesVenda?.cliente_id) {
      setDetalhesDividaAnterior(0)
      return
    }
    let cancelado = false
    dividasService.verificarCliente(detalhesVenda.cliente_id)
      .then((check) => {
        if (cancelado) return
        const outras = check.dividas.filter((d) => d.venda_id !== detalhesVenda.id)
        setDetalhesDividaAnterior(outras.reduce((sum, d) => sum + d.saldo, 0))
      })
      .catch(() => { if (!cancelado) setDetalhesDividaAnterior(0) })
    return () => { cancelado = true }
  }, [detalhesVenda])

  function handleFormatoFactura(formato: FormatoFolha) {
    setFormatoFactura(formato)
    guardarFormatoFactura(formato)
  }

  function openNovaVenda() {
    setClienteMode('nenhum')
    setClienteId('')
    setNovoClienteNome('')
    setNovoClienteTelefone('')
    setItens([{ produto_id: '', quantidade: 1 }])
    setCredito(false)
    setDescontoPercentual('')
    setValorFinalDesejado('')
    setDividaCheck(null)
    setConfirmarDivida(false)
    setDescontoDivida('')
    setNovaVendaOpen(true)
  }

  function addItem() {
    setItens((prev) => [...prev, { produto_id: '', quantidade: 1 }])
  }

  function removeItem(i: number) {
    setItens((prev) => prev.filter((_, idx) => idx !== i))
  }

  function updateItem(i: number, field: keyof ItemForm, value: string | number) {
    setItens((prev) =>
      prev.map((item, idx) => (idx === i ? { ...item, [field]: value } : item))
    )
  }

  function calcSubtotal(item: ItemForm): number {
    const produto = produtos.find((p) => p.id === item.produto_id)
    if (!produto) return 0
    return produto.preco_com_iva * item.quantidade
  }

  const totalEstimado = itens.reduce((sum, item) => sum + calcSubtotal(item), 0)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const validItens = itens.filter((i) => i.produto_id && i.quantidade > 0)
    if (validItens.length === 0) {
      toast.error(t('sales.toasts.minOneProduct'))
      return
    }
    if (dividaCheck?.tem_divida && !confirmarDivida) {
      toast.error(t('sales.toasts.debtConfirmRequired'))
      return
    }
    const vendaItens: ItemVendaInput[] = validItens.map((i) => ({
      produto_id: i.produto_id,
      quantidade: i.quantidade,
    }))
    setSaving(true)
    try {
      const payload: VendaCreate = {
        itens: vendaItens,
        cliente_id: clienteMode === 'existente' && clienteId ? clienteId : null,
        cliente:
          clienteMode === 'novo' && novoClienteNome
            ? { nome: novoClienteNome, telefone: novoClienteTelefone || undefined }
            : null,
        credito,
        ...(descontoPercentual ? { desconto_percentual: Number(descontoPercentual) } : {}),
        ...(valorFinalDesejado ? { valor_final_desejado: Number(valorFinalDesejado) } : {}),
        ...(dividaCheck?.tem_divida && confirmarDivida
          ? { desconto_divida: descontoDivida ? Number(descontoDivida) : 0 }
          : {}),
      }
      const telefoneCliente =
        clienteMode === 'existente' && clienteId
          ? clientes.find((c) => c.id === clienteId)?.telefone ?? null
          : clienteMode === 'novo'
            ? novoClienteTelefone || null
            : null

      const nova = await vendasService.criar(payload)
      setVendas((prev) => [nova, ...prev])
      toast.success(t('sales.toasts.registered'))
      setNovaVendaOpen(false)
      // dividaCheck ainda reflete o saldo do cliente ANTES desta venda (foi
      // carregado ao selecionar o cliente, antes do submit) — é exatamente
      // a dívida anterior a somar no recibo, se houver.
      setVendaConcluida({
        venda: nova,
        telefone: telefoneCliente,
        dividaAnterior: dividaCheck?.tem_divida ? dividaCheck.total_devido : 0,
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('sales.toasts.registerError'))
    } finally {
      setSaving(false)
    }
  }

  async function handlePartilharPdfWhatsapp(venda: VendaResponse, dividaAnterior = 0) {
    setSharingPdf(true)
    try {
      const creditoAplicado = venda.credito_cliente_aplicado ?? 0
      const totalAPagarVenda = venda.total_a_pagar ?? venda.total_final
      const totalGeralAPagar = totalAPagarVenda + dividaAnterior
      const temExtras = dividaAnterior > 0 || creditoAplicado > 0
      const linhasExtras = temExtras
        ? [
            ...(creditoAplicado > 0 ? [`${t('sales.creditBalanceApplied')}: -${formatKz(creditoAplicado)}`] : []),
            ...(dividaAnterior > 0 ? [`${t('sales.previousDebt')}: ${formatKz(dividaAnterior)}`] : []),
            `${t('sales.totalToPay')}: ${formatKz(totalGeralAPagar)}`,
          ]
        : []
      const blob = await getTablePdfBlob({
        title: t('sales.detailsTitle'),
        subtitle: venda.cliente_nome,
        infoLines: [
          `${t('invoices.colNumber')}: ${referenciaVenda(venda)}`,
          `${t('sales.detailsOperator')}: ${venda.utilizador_nome}`,
          `${t('sales.detailsDate')}: ${format(new Date(venda.criado_em), 'dd/MM/yyyy HH:mm')}`,
          venda.credito
            ? `${t('sales.colType')}: ${venda.credito_pago ? t('sales.creditPaid') : t('sales.creditPending')}${venda.numero_factura != null ? ` #${venda.numero_factura}` : ''}`
            : `${t('sales.colType')}: ${t('sales.cash')}`,
          ...linhasExtras,
        ],
        columns: [
          { header: t('sales.detailsItems'), key: 'produto' },
          { header: t('sales.qty'), key: 'quantidade', align: 'right' },
          { header: t('sales.subtotal'), key: 'subtotal', align: 'right' },
        ],
        rows: venda.itens.map((i) => ({
          produto: i.produto_nome, quantidade: i.quantidade, subtotal: formatKz(i.subtotal),
        })),
        totalsRow: [t('sales.detailsFinalTotal'), '', formatKz(venda.total_final)],
        qrUrl: `${window.location.origin}/vendas`,
      })
      const file = new File([blob], `venda-${venda.id.slice(0, 8)}.pdf`, { type: 'application/pdf' })
      const telefoneCliente = clientes.find((c) => c.id === venda.cliente_id)?.telefone ?? null
      const formaPagamentoLabel = venda.credito ? t('sales.paymentMethodCredit') : t('sales.cash')
      const mensagem = [
        `*ELECTRO VENDOS* — ${t('sales.detailsTitle')}`,
        `${t('invoices.colNumber')}: ${referenciaVenda(venda)}`,
        `${t('sales.detailsClient')}: ${venda.cliente_nome}`,
        `${t('sales.detailsDate')}: ${format(new Date(venda.criado_em), 'dd/MM/yyyy HH:mm')}`,
        `${t('sales.fieldPaymentMethod')}: ${formaPagamentoLabel}`,
        `${t('sales.detailsFinalTotal')}: ${formatKz(venda.total_final)}`,
        ...linhasExtras,
      ].join('\n')
      const resultado = await partilharArquivoOuTexto(file, mensagem, telefoneCliente)
      if (resultado === 'descarregado') {
        toast.info(t('suppliers.toasts.pdfDownloadedAttachManually'))
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.loadError'))
    } finally {
      setSharingPdf(false)
    }
  }

  async function handleCancelarVenda() {
    if (!cancelarVendaAlvo) return
    setCancelando(true)
    try {
      const anulada = await vendasService.cancelar(cancelarVendaAlvo.id)
      setVendas((prev) => prev.map((v) => (v.id === anulada.id ? anulada : v)))
      setDetalhesVenda((prev) => (prev && prev.id === anulada.id ? anulada : prev))
      toast.success(t('sales.toasts.cancelled'))
      setCancelarVendaAlvo(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('sales.toasts.cancelError'))
    } finally {
      setCancelando(false)
    }
  }

  const filtered = [...vendas]
    .sort((a, b) => new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime())
    .filter(
      (v) =>
        v.cliente_nome.toLowerCase().includes(search.toLowerCase()) ||
        v.utilizador_nome.toLowerCase().includes(search.toLowerCase())
    )
  const { page, pageItems, totalPages, setPage, resetPage } = usePagination(filtered)

  const clienteModeLabel = (m: 'nenhum' | 'existente' | 'novo') => {
    if (m === 'nenhum')    return t('sales.noClient')
    if (m === 'existente') return t('sales.existingClient')
    return t('sales.newClient')
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-muted-foreground text-sm">{t('sales.count', { count: vendas.length })}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="gap-2 shrink-0"
            disabled={filtered.length === 0}
            onClick={() => exportTablePdf({
              title: t('sales.title'),
              columns: [
                { header: t('sales.colDate'), key: 'data' },
                { header: t('sales.colClient'), key: 'cliente' },
                { header: t('sales.colOperator'), key: 'operador' },
                { header: t('sales.colItems'), key: 'itens', align: 'right' },
                { header: t('sales.colNetTotal'), key: 'liquido', align: 'right' },
                { header: t('sales.colFinalTotal'), key: 'total', align: 'right' },
                { header: t('sales.colType'), key: 'tipo' },
              ],
              rows: filtered.map((v) => ({
                data: format(new Date(v.criado_em), 'dd/MM/yyyy HH:mm'), cliente: v.cliente_nome,
                operador: v.utilizador_nome, itens: v.itens.length, liquido: formatKz(v.total_sem_iva),
                total: formatKz(v.total_final),
                tipo: v.credito ? (v.credito_pago ? t('sales.creditPaid') : t('sales.creditPending')) : t('sales.cash'),
              })),
              filename: 'vendas',
            })}
          >
            <FileDown className="size-4" />
            {t('common.downloadPdf')}
          </Button>
          <Button onClick={openNovaVenda} className="gap-2 shrink-0">
            <Plus className="size-4" />
            {t('sales.new')}
          </Button>
        </div>
      </div>

      <div className="relative w-full max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          placeholder={t('sales.searchPlaceholder')}
          value={search}
          onChange={(e) => { setSearch(e.target.value); resetPage() }}
          className="pl-9"
        />
      </div>

      <div className="rounded-md border bg-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('sales.colDate')}</TableHead>
              <TableHead>{t('sales.colClient')}</TableHead>
              <TableHead>{t('sales.colOperator')}</TableHead>
              <TableHead className="text-right">{t('sales.colItems')}</TableHead>
              <TableHead className="text-right">{t('sales.colNetTotal')}</TableHead>
              <TableHead className="text-right">{t('sales.colFinalTotal')}</TableHead>
              <TableHead>{t('sales.colType')}</TableHead>
              <TableHead className="text-right">{t('sales.colActions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 8 }).map((_, j) => (
                    <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                  {t('sales.empty')}
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="text-sm text-muted-foreground">
                    {format(new Date(v.criado_em), 'dd/MM/yyyy HH:mm')}
                  </TableCell>
                  <TableCell className="font-medium">{v.cliente_nome}</TableCell>
                  <TableCell className="text-muted-foreground">{v.utilizador_nome}</TableCell>
                  <TableCell className="text-right">
                    <Badge variant="secondary">{v.itens.length}</Badge>
                  </TableCell>
                  <TableCell className="text-right">{formatKz(v.total_sem_iva)}</TableCell>
                  <TableCell className="text-right font-semibold">{formatKz(v.total_final)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      {v.cancelada_em && <Badge variant="destructive">{t('sales.cancelled')}</Badge>}
                      {v.credito ? (
                        <>
                          <Badge variant={v.credito_pago ? 'default' : 'destructive'}>
                            {v.credito_pago ? t('sales.creditPaid') : t('sales.creditPending')}
                          </Badge>
                          {v.numero_factura != null && (
                            <span className="text-xs text-muted-foreground">#{v.numero_factura}</span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground text-xs">{t('sales.cash')}</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => setDetalhesVenda(v)}>
                      <Eye className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <TablePagination page={page} totalPages={totalPages} onPageChange={setPage} />

      {/* Nova venda dialog */}
      <Dialog open={novaVendaOpen} onOpenChange={setNovaVendaOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('sales.newTitle')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-5 pt-2">
            <div className="space-y-3">
              <Label>{t('sales.clientLabel')}</Label>
              <div className="flex gap-2">
                {(['nenhum', 'existente', 'novo'] as const).map((m) => (
                  <Button
                    key={m}
                    type="button"
                    variant={clienteMode === m ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setClienteMode(m)}
                  >
                    {clienteModeLabel(m)}
                  </Button>
                ))}
              </div>

              {clienteMode === 'existente' && (
                <Combobox
                  options={clientes.map((c) => ({
                    value: c.id,
                    label: c.nome + (c.telefone ? ` · ${c.telefone}` : ''),
                  }))}
                  value={clienteId}
                  onValueChange={setClienteId}
                  placeholder={t('sales.selectClient')}
                  searchPlaceholder={t('common.search')}
                  emptyText={t('clients.empty')}
                />
              )}

              {clienteMode === 'novo' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>{t('sales.clientName')} *</Label>
                    <Input
                      value={novoClienteNome}
                      onChange={(e) => setNovoClienteNome(e.target.value)}
                      placeholder={t('sales.clientName')}
                      maxLength={100}
                      required={clienteMode === 'novo'}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t('sales.clientPhone')}</Label>
                    <Input
                      value={novoClienteTelefone}
                      onChange={(e) => setNovoClienteTelefone(e.target.value)}
                      placeholder="923456789"
                      maxLength={20}
                    />
                  </div>
                </div>
              )}

              {dividaCheck?.tem_divida && (
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertTitle>{t('sales.debtWarningTitle')}</AlertTitle>
                  <AlertDescription>
                    <p>
                      {dividaCheck.mensagem ?? t('sales.debtWarningDesc', { value: formatKz(dividaCheck.total_devido) })}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <Checkbox
                        id="confirmar-divida"
                        checked={confirmarDivida}
                        onCheckedChange={(v) => setConfirmarDivida(v === true)}
                      />
                      <Label htmlFor="confirmar-divida" className="font-normal cursor-pointer">
                        {t('sales.debtConfirmLabel')}
                      </Label>
                    </div>
                    {confirmarDivida && (
                      <div className="w-full sm:w-48 pt-1 space-y-1">
                        <Label htmlFor="desconto-divida" className="text-xs">{t('sales.debtDiscountLabel')}</Label>
                        <Input
                          id="desconto-divida"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={descontoDivida}
                          onChange={(e) => setDescontoDivida(e.target.value)}
                          placeholder="0"
                        />
                      </div>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {clienteMode === 'existente' && (clientes.find((c) => c.id === clienteId)?.saldo_credito ?? 0) > 0 && (
                <Alert className="border-green-200 bg-green-50 text-green-800 [&>svg]:text-green-600">
                  <Wallet />
                  <AlertTitle>{t('sales.creditBalanceTitle')}</AlertTitle>
                  <AlertDescription className="text-green-700">
                    {t('sales.creditBalanceDesc', {
                      value: formatKz(clientes.find((c) => c.id === clienteId)?.saldo_credito ?? 0),
                    })}
                  </AlertDescription>
                </Alert>
              )}
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label>{t('sales.products')}</Label>
                <Button type="button" variant="outline" size="sm" onClick={addItem}>
                  <Plus className="size-3.5 mr-1" />
                  {t('sales.addProduct')}
                </Button>
              </div>

              <div className="space-y-2">
                {itens.map((item, i) => {
                  const produto = produtos.find((p) => p.id === item.produto_id)
                  return (
                    <div key={i} className="flex flex-col sm:flex-row gap-2 items-start sm:items-end">
                      <div className="flex-1 w-full space-y-1">
                        {i === 0 && <span className="text-xs text-muted-foreground">{t('sales.selectProduct').replace('...','')}</span>}
                        <Combobox
                          options={produtos.map((p) => ({
                            value: p.id,
                            label: `${p.nome} — ${formatKz(p.preco_com_iva)}`,
                          }))}
                          value={item.produto_id}
                          onValueChange={(v) => updateItem(i, 'produto_id', v)}
                          placeholder={t('sales.selectProduct')}
                          searchPlaceholder={t('common.search')}
                          emptyText={t('products.empty')}
                        />
                      </div>
                      <div className="w-full sm:w-24 space-y-1">
                        {i === 0 && <span className="text-xs text-muted-foreground">{t('sales.qty')}</span>}
                        <Input
                          type="number"
                          min="1"
                          max={produto?.stock_atual ?? 9999}
                          value={item.quantidade}
                          onChange={(e) => updateItem(i, 'quantidade', Number(e.target.value))}
                        />
                      </div>
                      <div className="w-full sm:w-28 space-y-1">
                        {i === 0 && <span className="text-xs text-muted-foreground">{t('sales.subtotal')}</span>}
                        <div className="h-9 flex items-center px-3 border rounded-md bg-muted/30 text-sm font-medium">
                          {formatKz(calcSubtotal(item))}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeItem(i)}
                        disabled={itens.length === 1}
                        className="sm:self-end"
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </div>
                  )
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center gap-2 pt-2">
                  <Checkbox
                    id="venda-credito"
                    checked={credito}
                    onCheckedChange={(v) => setCredito(v === true)}
                  />
                  <Label htmlFor="venda-credito" className="font-normal cursor-pointer">
                    {t('sales.creditSaleLabel')}
                  </Label>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="desconto-pct" className="text-xs">{t('sales.discountLabel')}</Label>
                  <Input
                    id="desconto-pct"
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={descontoPercentual}
                    onChange={(e) => setDescontoPercentual(e.target.value)}
                    placeholder="0"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="valor-final" className="text-xs">{t('sales.finalValueLabel')}</Label>
                  <Input
                    id="valor-final"
                    type="number"
                    min="0"
                    step="0.01"
                    value={valorFinalDesejado}
                    onChange={(e) => setValorFinalDesejado(e.target.value)}
                    placeholder="Ex: 5000"
                  />
                  <p className="text-xs text-muted-foreground">{t('sales.finalValueHint')}</p>
                </div>
              </div>

              <div className="flex justify-end">
                <div className="text-right">
                  <p className="text-sm text-muted-foreground">{t('sales.estimatedTotal')}</p>
                  <p className="text-xl font-bold">{formatKz(totalEstimado)}</p>
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setNovaVendaOpen(false)} disabled={saving}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t('sales.registering') : t('sales.register')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Venda registada — o que fazer a seguir */}
      <Dialog open={!!vendaConcluida} onOpenChange={() => setVendaConcluida(null)}>
        <DialogContent className="max-w-[95vw] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('sales.doneTitle')}</DialogTitle>
          </DialogHeader>
          {vendaConcluida && (
            <div className="space-y-3 pt-2">
              <p className="text-sm text-muted-foreground">
                {t('sales.doneDesc', { total: formatKz(vendaConcluida.venda.total_final) })}
              </p>
              {vendaConcluida.venda.credito_cliente_aplicado > 0 && (
                <div className="space-y-1 text-sm rounded-md border border-green-200 bg-green-50 p-3">
                  <div className="flex justify-between text-green-700">
                    <span>{t('sales.creditBalanceApplied')}</span>
                    <span className="font-semibold">-{formatKz(vendaConcluida.venda.credito_cliente_aplicado)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-green-800">
                    <span>{t('sales.totalToPay')}</span>
                    <span>{formatKz(vendaConcluida.venda.total_a_pagar)}</span>
                  </div>
                </div>
              )}
              <div className="space-y-2">
                <Label>{t('deliveryNotes.fieldFormat')}</Label>
                <FormatoFacturaSelect value={formatoFactura} onChange={handleFormatoFactura} t={t} />
              </div>
              <div className="grid gap-2">
                <Button
                  variant="outline"
                  className="justify-start gap-2"
                  onClick={() => visualizarVenda(
                    vendaConcluida.venda,
                    clientes.find((c) => c.id === vendaConcluida.venda.cliente_id)?.nif,
                    formatoFactura
                  )}
                >
                  <Eye className="size-4" />
                  {t('sales.preview')}
                </Button>
                <Button
                  variant="outline"
                  className="justify-start gap-2"
                  onClick={() => imprimirVenda(
                    vendaConcluida.venda,
                    clientes.find((c) => c.id === vendaConcluida.venda.cliente_id)?.nif,
                    formatoFactura
                  )}
                >
                  <Printer className="size-4" />
                  {t('sales.printReceipt')}
                </Button>
                <Button
                  variant="outline"
                  className="justify-start gap-2 text-green-600 border-green-200 hover:bg-green-50 hover:text-green-700"
                  onClick={() => partilharVendaWhatsapp(vendaConcluida.venda, vendaConcluida.telefone, vendaConcluida.dividaAnterior)}
                >
                  <MessageCircle className="size-4" />
                  {t('sales.shareWhatsapp')}
                </Button>
              </div>
              <Button variant="ghost" className="w-full gap-2" onClick={() => setVendaConcluida(null)}>
                <X className="size-4" />
                {t('common.close')}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Detalhes venda dialog */}
      <Dialog open={!!detalhesVenda} onOpenChange={() => setDetalhesVenda(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <div className="flex items-center justify-between pr-6">
              <DialogTitle>{t('sales.detailsTitle')}</DialogTitle>
              {detalhesVenda && (
                <div className="flex gap-2 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    onClick={() => setNotaEntregaOrigem({
                      tipo: 'venda',
                      ref: detalhesVenda.id.slice(0, 8).toUpperCase(),
                      clienteNome: detalhesVenda.cliente_nome,
                      clienteNif: clientes.find((c) => c.id === detalhesVenda.cliente_id)?.nif ?? null,
                      data: detalhesVenda.criado_em,
                      itens: detalhesVenda.itens.map((i) => ({ produto_nome: i.produto_nome, quantidade: i.quantidade })),
                    })}
                  >
                    <FileSignature className="size-4" />
                    {t('deliveryNotes.buttonLabel')}
                  </Button>
                  <FormatoFacturaSelect
                    value={formatoFactura}
                    onChange={handleFormatoFactura}
                    t={t}
                    className="h-8 w-[76px]"
                    compacto
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    onClick={() => imprimirVenda(
                      detalhesVenda,
                      clientes.find((c) => c.id === detalhesVenda.cliente_id)?.nif,
                      formatoFactura
                    )}
                  >
                    <Printer className="size-4" />
                    {t('sales.printReceipt')}
                  </Button>
                </div>
              )}
            </div>
          </DialogHeader>
          {detalhesVenda && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-muted-foreground">{t('sales.detailsClient')}</p>
                  <p className="font-medium">{detalhesVenda.cliente_nome}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t('sales.detailsOperator')}</p>
                  <p className="font-medium">{detalhesVenda.utilizador_nome}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t('sales.detailsDate')}</p>
                  <p>{format(new Date(detalhesVenda.criado_em), 'dd/MM/yyyy HH:mm')}</p>
                </div>
                {detalhesVenda.credito && (
                  <div>
                    <p className="text-muted-foreground">{t('sales.colType')}</p>
                    <Badge variant={detalhesVenda.credito_pago ? 'default' : 'destructive'}>
                      {detalhesVenda.credito_pago ? t('sales.creditPaid') : t('sales.creditPending')}
                    </Badge>
                  </div>
                )}
                {detalhesVenda.credito && detalhesVenda.numero_factura != null && (
                  <div>
                    <p className="text-muted-foreground">{t('invoices.colNumber')}</p>
                    <p className="font-medium">{detalhesVenda.numero_factura}</p>
                  </div>
                )}
                {detalhesVenda.cancelada_em && (
                  <div>
                    <p className="text-muted-foreground">{t('sales.cancelled')}</p>
                    <p className="font-medium">{format(new Date(detalhesVenda.cancelada_em), 'dd/MM/yyyy HH:mm')}</p>
                  </div>
                )}
              </div>

              <Separator />

              <div className="space-y-2">
                <p className="text-sm font-medium">{t('sales.detailsItems')}</p>
                {detalhesVenda.itens.map((item) => (
                  <div key={item.id} className="flex justify-between text-sm">
                    <span>{item.produto_nome} × {item.quantidade}</span>
                    <span>{formatKz(item.subtotal)}</span>
                  </div>
                ))}
              </div>

              <Separator />

              <div className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('sales.detailsNetSubtotal')}</span>
                  <span>{formatKz(detalhesVenda.total_sem_iva)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('sales.detailsVat')}</span>
                  <span>{formatKz(detalhesVenda.total_iva)}</span>
                </div>
                {detalhesVenda.desconto_percentual > 0 && (
                  <div className="flex justify-between text-green-600">
                    <span>{t('sales.detailsDiscount', { pct: detalhesVenda.desconto_percentual })}</span>
                    <span>-{formatKz(detalhesVenda.total_desconto)}</span>
                  </div>
                )}
                <div className={`flex justify-between ${detalhesVenda.credito_cliente_aplicado > 0 ? '' : 'font-bold text-base'} pt-1`}>
                  <span>{t('sales.detailsFinalTotal')}</span>
                  <span>{formatKz(detalhesVenda.total_final)}</span>
                </div>
                {detalhesVenda.credito_cliente_aplicado > 0 && (
                  <>
                    <div className="flex justify-between text-green-600">
                      <span>{t('sales.creditBalanceApplied')}</span>
                      <span>-{formatKz(detalhesVenda.credito_cliente_aplicado)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-base pt-1">
                      <span>{t('sales.totalToPay')}</span>
                      <span>{formatKz(detalhesVenda.total_a_pagar)}</span>
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  className="gap-2 text-green-600 border-green-200 hover:bg-green-50 hover:text-green-700"
                  onClick={() => partilharVendaWhatsapp(
                    detalhesVenda,
                    clientes.find((c) => c.id === detalhesVenda.cliente_id)?.telefone ?? null,
                    detalhesDividaAnterior
                  )}
                >
                  <MessageCircle className="size-4" />
                  {t('sales.shareTextWhatsapp')}
                </Button>
                <Button
                  variant="outline"
                  className="gap-2 text-green-600 border-green-200 hover:bg-green-50 hover:text-green-700"
                  disabled={sharingPdf}
                  onClick={() => handlePartilharPdfWhatsapp(detalhesVenda, detalhesDividaAnterior)}
                >
                  <FileDown className="size-4" />
                  {sharingPdf ? t('reports.loading') : t('sales.sharePdfWhatsapp')}
                </Button>
              </div>

              {isGestor && !detalhesVenda.cancelada_em && (
                <Button
                  variant="destructive"
                  className="w-full gap-2"
                  onClick={() => setCancelarVendaAlvo(detalhesVenda)}
                >
                  <XCircle className="size-4" />
                  {t('sales.cancelSale')}
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Anular venda — confirmação */}
      <AlertDialog open={!!cancelarVendaAlvo} onOpenChange={(open) => !open && setCancelarVendaAlvo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('sales.cancelSaleConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('sales.cancelSaleConfirmDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelando}>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleCancelarVenda}
              disabled={cancelando}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {cancelando ? t('common.loading') : t('sales.cancelSale')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <NotaEntregaDialog origem={notaEntregaOrigem} clientes={clientes} onClose={() => setNotaEntregaOrigem(null)} t={t} />
    </div>
  )
}

const FORMAS_PAGAMENTO = ['Dinheiro', 'Transferência', 'Multicaixa', 'TPA'] as const

/* ── Pagar dívida dialog (dívidas de crédito) ────────────────────── */
function PagarDividaDialog({
  divida, onSuccess, onClose, t,
}: {
  divida: DividaResponse | null
  onSuccess: (
    updated: DividaResponse, valorPago: number, moeda: MoedaPagamento, excedente: number,
    formaPagamento: string | null, numeroRecibo: string | number | null
  ) => void
  onClose: () => void
  t: TFunction
}) {
  const [valor, setValor] = useState('')
  const [moeda, setMoeda] = useState<MoedaPagamento>('KZ')
  const [formaPagamento, setFormaPagamento] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (divida) {
      setValor(String(divida.saldo))
      setMoeda('KZ')
      setFormaPagamento('')
    }
  }, [divida])

  // Excesso do valor digitado sobre o saldo em aberto — a API não bloqueia
  // mais pagamentos acima do saldo, o excedente vira saldo de crédito do
  // cliente automaticamente (ver MT0090).
  const excedentePrevisto = divida && valor ? Math.max(0, Number(valor) - divida.saldo) : 0

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!divida || !valor || Number(valor) <= 0) {
      toast.error(t('installments.toasts.invalidValue'))
      return
    }
    setSaving(true)
    try {
      const valorPago = Number(valor)
      const excedente = Math.max(0, valorPago - divida.saldo)
      const updated = await dividasService.pagar(divida.id, {
        valor: valorPago,
        moeda,
        forma_pagamento: formaPagamento || undefined,
      })
      // O pagamento que acabou de ser feito é sempre o de maior `numero`
      // (sequencial, atribuído pela API a cada recibo) na lista devolvida.
      const ultimoPagamento = [...updated.pagamentos].sort((a, b) => (b.numero ?? 0) - (a.numero ?? 0))[0]
      const numeroRecibo = ultimoPagamento?.numero_formatado ?? ultimoPagamento?.numero ?? null
      onSuccess(updated, valorPago, moeda, excedente, formaPagamento || null, numeroRecibo)
      toast.success(t('sales.toasts.debtPaymentRegistered'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('sales.toasts.debtPaymentError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!divida} onOpenChange={onClose}>
      <DialogContent className="max-w-[95vw] sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('sales.payDebtTitle')}</DialogTitle>
        </DialogHeader>
        {divida && (
          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            <p className="text-sm text-muted-foreground">
              {divida.cliente_nome ?? '—'} · {t('installments.colBalance')}{' '}
              <span className="font-semibold text-foreground">{formatKz(divida.saldo)}</span>
            </p>
            <div className="space-y-2">
              <Label htmlFor="valor-divida">{t('installments.fieldValue')} *</Label>
              <Input
                id="valor-divida"
                type="number"
                min="0.01"
                step="0.01"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                required
              />
              {excedentePrevisto > 0 && (
                <p className="text-xs text-green-600">
                  {t('sales.debtOverpaymentHint', { value: formatKz(excedentePrevisto) })}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>{t('suppliers.paymentCurrency')}</Label>
              <Select value={moeda} onValueChange={(v) => setMoeda(v as MoedaPagamento)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MOEDAS_PAGAMENTO.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t('sales.fieldPaymentMethod')}</Label>
              <Select value={formaPagamento || '__none__'} onValueChange={(v) => setFormaPagamento(v === '__none__' ? '' : v)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t('sales.paymentMethodNotInformed')}</SelectItem>
                  {FORMAS_PAGAMENTO.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t('common.registering') : t('common.register')}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/* ── Tab: Dívidas (vendas a crédito) ─────────────────────────────── */
function DividasCreditoTab({ t }: { t: TFunction }) {
  const navigate = useNavigate()
  const [dividas, setDividas] = useState<DividaResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [searchNumero, setSearchNumero] = useState('')
  const [statusFiltro, setStatusFiltro] = useState<'DIVIDA' | 'PAGA' | 'TODAS'>('DIVIDA')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [pagarDivida, setPagarDivida] = useState<DividaResponse | null>(null)
  const [clientes, setClientes] = useState<ClienteResponse[]>([])
  const [pagamentoConcluido, setPagamentoConcluido] = useState<{
    divida: DividaResponse; valor: number; moeda: MoedaPagamento; telefone: string | null
    excedente: number; formaPagamento: string | null; numeroRecibo: string | number | null
  } | null>(null)
  // Extrato do cliente já com o pagamento acabado de registar — junta à
  // mensagem de WhatsApp as facturas ainda em dívida e os respetivos recibos.
  // undefined = a carregar; null = falhou (o recibo segue sem o extrato).
  const [extratoPagamento, setExtratoPagamento] = useState<ExtratoCliente | null | undefined>(undefined)

  const filtered = dividas
    .filter((d) => (d.cliente_nome ?? '').toLowerCase().includes(search.toLowerCase()))
    .filter((d) => {
      if (!searchNumero) return true
      const termo = searchNumero.trim().toLowerCase()
      return String(d.numero ?? '').includes(termo) || (d.numero_formatado ?? '').toLowerCase().includes(termo)
    })
  const { page, pageItems, totalPages, setPage, resetPage } = usePagination(filtered)

  async function load() {
    setLoading(true)
    try {
      const data = await dividasService.listar({
        status: statusFiltro === 'TODAS' ? undefined : statusFiltro,
        data_inicio: dataInicio ? new Date(dataInicio).toISOString() : undefined,
        data_fim: dataFim ? new Date(dataFim + 'T23:59:59').toISOString() : undefined,
      })
      setDividas(data)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.loadError'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load(); resetPage() }, [statusFiltro, dataInicio, dataFim])
  useEffect(() => { clientesService.listar().then(setClientes).catch(() => {}) }, [])

  function handlePago(
    updated: DividaResponse, valorPago: number, moeda: MoedaPagamento, excedente: number,
    formaPagamento: string | null, numeroRecibo: string | number | null
  ) {
    setDividas((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
    setPagarDivida(null)
    const telefone = clientes.find((c) => c.id === updated.cliente_id)?.telefone ?? null
    setPagamentoConcluido({ divida: updated, valor: valorPago, moeda, telefone, excedente, formaPagamento, numeroRecibo })
    setExtratoPagamento(undefined)
    relatoriosService.extratoCliente(updated.cliente_id)
      .then(setExtratoPagamento)
      .catch(() => setExtratoPagamento(null))
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder={t('sales.searchPlaceholder')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); resetPage() }}
            className="pl-9"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t('sales.searchByNumber')}</Label>
          <Input
            placeholder={t('sales.searchByNumberPlaceholder')}
            value={searchNumero}
            onChange={(e) => { setSearchNumero(e.target.value); resetPage() }}
            className="w-32"
            inputMode="numeric"
          />
        </div>
        <div className="flex gap-2">
          {(['DIVIDA', 'PAGA', 'TODAS'] as const).map((s) => (
            <Button
              key={s}
              type="button"
              variant={statusFiltro === s ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStatusFiltro(s)}
            >
              {t(`sales.debtStatus.${s}`)}
            </Button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">{t('reports.startDate')}</Label>
            <Input type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} className="w-36" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t('reports.endDate')}</Label>
            <Input type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} className="w-36" />
          </div>
        </div>
        <Button
          variant="outline"
          className="gap-2"
          disabled={filtered.length === 0}
          onClick={() => exportTablePdf({
            title: t('sales.tabDebts'),
            infoLines: [`${t('reports.period')}: ${formatPeriodoPdf(dataInicio, dataFim, t('reports.periodAllTime'))}`],
            columns: [
              { header: t('sales.colClient'), key: 'cliente' },
              { header: t('sales.debtProduct'), key: 'produto' },
              { header: t('installments.colTotal'), key: 'total', align: 'right' },
              { header: t('installments.colPaid'), key: 'pago', align: 'right' },
              { header: t('installments.colBalance'), key: 'saldo', align: 'right' },
              { header: t('installments.colStatus'), key: 'status' },
              { header: t('installments.colDate'), key: 'data' },
            ],
            rows: filtered.map((d) => ({
              cliente: d.cliente_nome ?? '—', produto: d.produto_nome ?? '—',
              total: formatKz(d.valor_total), pago: formatKz(d.valor_pago), saldo: formatKz(d.saldo),
              status: d.status, data: format(new Date(d.criado_em), 'dd/MM/yyyy'),
            })),
            filename: 'dividas-clientes',
          })}
        >
          <FileDown className="size-4" />
          {t('common.downloadPdf')}
        </Button>
        <Button
          variant="outline"
          className="gap-2"
          disabled={filtered.every((d) => d.pagamentos.length === 0)}
          onClick={() => exportTablePdf({
            title: t('installments.paymentHistoryTitle'),
            infoLines: [`${t('reports.period')}: ${formatPeriodoPdf(dataInicio, dataFim, t('reports.periodAllTime'))}`],
            columns: [
              { header: t('sales.colClient'), key: 'cliente' },
              { header: t('sales.debtProduct'), key: 'produto' },
              { header: t('common.date'), key: 'data' },
              { header: t('common.total'), key: 'valor', align: 'right' },
              { header: t('suppliers.paymentCurrency'), key: 'moeda' },
            ],
            rows: filtered.flatMap((d) => d.pagamentos.map((p) => ({
              cliente: d.cliente_nome ?? '—', produto: d.produto_nome ?? '—',
              data: format(new Date(p.data_pagamento), 'dd/MM/yyyy HH:mm'),
              valor: formatKz(p.valor), moeda: p.moeda,
            }))),
            filename: 'historico-pagamentos-clientes',
          })}
        >
          <FileDown className="size-4" />
          {t('installments.downloadPaymentHistory')}
        </Button>
      </div>

      <div className="rounded-md border bg-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('invoices.colNumber')}</TableHead>
              <TableHead>{t('sales.colClient')}</TableHead>
              <TableHead>{t('sales.debtProduct')}</TableHead>
              <TableHead className="text-right">{t('installments.colTotal')}</TableHead>
              <TableHead className="text-right">{t('installments.colPaid')}</TableHead>
              <TableHead className="text-right">{t('installments.colBalance')}</TableHead>
              <TableHead>{t('installments.colStatus')}</TableHead>
              <TableHead>{t('installments.colDate')}</TableHead>
              <TableHead className="text-right">{t('installments.colActions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 9 }).map((_, j) => (
                    <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                  {t('sales.debtEmpty')}
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((d) => {
                const somenteHistorico = d.status === 'PAGA'
                return (
                  <TableRow
                    key={d.id}
                    className={somenteHistorico ? 'cursor-pointer hover:bg-muted/40' : undefined}
                    onClick={somenteHistorico ? () => navigate(`/dividas/${d.id}`) : undefined}
                  >
                    <TableCell className="text-muted-foreground text-sm font-mono">{d.numero_formatado ?? d.numero ?? '—'}</TableCell>
                    <TableCell className="font-medium">{d.cliente_nome ?? '—'}</TableCell>
                    <TableCell className="text-muted-foreground">{d.produto_nome ?? '—'}</TableCell>
                    <TableCell className="text-right">{formatKz(d.valor_total)}</TableCell>
                    <TableCell className="text-right text-green-600">{formatKz(d.valor_pago)}</TableCell>
                    <TableCell className="text-right font-medium text-destructive">{formatKz(d.saldo)}</TableCell>
                    <TableCell>
                      <Badge variant={d.status === 'PAGA' ? 'default' : 'destructive'}>{d.status}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {format(new Date(d.criado_em), 'dd/MM/yyyy')}
                    </TableCell>
                    <TableCell className="text-right">
                      {somenteHistorico ? (
                        <Button variant="ghost" size="icon" title={t('installments.paymentHistoryTitle')} onClick={() => navigate(`/dividas/${d.id}`)}>
                          <History className="size-4 text-muted-foreground" />
                        </Button>
                      ) : (
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            title={t('installments.paymentHistoryTitle')}
                            onClick={() => navigate(`/dividas/${d.id}`)}
                            disabled={d.pagamentos.length === 0}
                          >
                            <History className="size-4 text-muted-foreground" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => setPagarDivida(d)}>
                            <Wallet className="size-4 text-primary" />
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      <TablePagination page={page} totalPages={totalPages} onPageChange={setPage} />

      <PagarDividaDialog
        divida={pagarDivida}
        onSuccess={handlePago}
        onClose={() => setPagarDivida(null)}
        t={t}
      />

      {/* Pagamento registado — perguntar se quer partilhar via WhatsApp */}
      <Dialog open={!!pagamentoConcluido} onOpenChange={() => setPagamentoConcluido(null)}>
        <DialogContent className="max-w-[95vw] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('sales.debtPaymentDoneTitle')}</DialogTitle>
          </DialogHeader>
          {pagamentoConcluido && (
            <div className="space-y-3 pt-2">
              <div className="space-y-1 text-sm">
                {pagamentoConcluido.numeroRecibo != null && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('invoices.colNumber')}</span>
                    <span className="font-medium">{pagamentoConcluido.numeroRecibo}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('sales.debtPaymentDonePaid')}</span>
                  <span className="font-semibold">{formatKz(pagamentoConcluido.valor)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('sales.debtPaymentDoneTotalPaid')}</span>
                  <span>{formatKz(pagamentoConcluido.divida.valor_pago)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('sales.debtPaymentDoneBalance')}</span>
                  <span className="font-semibold text-destructive">{formatKz(pagamentoConcluido.divida.saldo)}</span>
                </div>
                {extratoPagamento && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('reports.totalOwed')}</span>
                    <span className="font-semibold text-destructive">{formatKz(extratoPagamento.total_devido)}</span>
                  </div>
                )}
                {pagamentoConcluido.formaPagamento && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('sales.fieldPaymentMethod')}</span>
                    <span>{pagamentoConcluido.formaPagamento}</span>
                  </div>
                )}
              </div>
              {pagamentoConcluido.excedente > 0 && (
                <Alert className="border-green-200 bg-green-50 text-green-800 [&>svg]:text-green-600">
                  <Wallet />
                  <AlertTitle>{t('sales.debtOverpaymentDoneTitle')}</AlertTitle>
                  <AlertDescription className="text-green-700">
                    {t('sales.debtOverpaymentDoneDesc', { value: formatKz(pagamentoConcluido.excedente) })}
                  </AlertDescription>
                </Alert>
              )}
              <div className="grid gap-2 pt-1">
                <Button
                  variant="outline"
                  className="justify-start gap-2 text-green-600 border-green-200 hover:bg-green-50 hover:text-green-700"
                  onClick={() => partilharPagamentoDividaWhatsapp(
                    pagamentoConcluido.divida, pagamentoConcluido.valor, pagamentoConcluido.moeda,
                    pagamentoConcluido.telefone, pagamentoConcluido.excedente, pagamentoConcluido.formaPagamento,
                    pagamentoConcluido.numeroRecibo, extratoPagamento
                  )}
                  disabled={extratoPagamento === undefined}
                >
                  <MessageCircle className="size-4" />
                  {extratoPagamento === undefined ? t('reports.loading') : t('sales.shareWhatsapp')}
                </Button>
              </div>
              <Button variant="ghost" className="w-full gap-2" onClick={() => setPagamentoConcluido(null)}>
                <X className="size-4" />
                {t('common.close')}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* ── Main Page ────────────────────────────────────────────────── */
export default function VendasPage() {
  const { t } = useTranslation()

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t('sales.title')}</h1>
        <p className="text-muted-foreground text-sm">{t('sales.moduleSubtitle')}</p>
      </div>

      <Tabs defaultValue="vendas">
        <TabsList>
          <TabsTrigger value="vendas">{t('sales.tabSales')}</TabsTrigger>
          <TabsTrigger value="prestacoes">{t('sales.tabInstallments')}</TabsTrigger>
          <TabsTrigger value="dividas">{t('sales.tabDebts')}</TabsTrigger>
        </TabsList>
        <div className="mt-4">
          <TabsContent value="vendas"><VendasTab t={t} /></TabsContent>
          <TabsContent value="prestacoes"><PrestacoesPage /></TabsContent>
          <TabsContent value="dividas"><DividasCreditoTab t={t} /></TabsContent>
        </div>
      </Tabs>
    </div>
  )
}
