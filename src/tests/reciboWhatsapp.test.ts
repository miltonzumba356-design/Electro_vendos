/**
 * Mensagem final do recibo de pagamento de dívida enviado por WhatsApp:
 * "Dívida totalmente quitada" só quando o cliente não deve mais nada no total.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { partilharPagamentoDividaWhatsapp } from '@/lib/recibo'
import type { DividaResponse, ExtratoCliente } from '@/types'

const divida = (saldo: number): DividaResponse => ({
  id: 'div-1', numero: 421, cliente_id: 'cli-1', cliente_nome: 'Cliente', venda_id: null,
  produto_nome: 'CHOCOLATE AKSU', valor_total: 1410000, valor_pago: 1410000 - saldo, saldo,
  status: saldo > 0 ? 'DIVIDA' : 'PAGO', criado_em: '2026-12-01T10:00:00Z', pago_em: null, pagamentos: [],
})

const extrato = (total_devido: number): ExtratoCliente => ({
  cliente_id: 'cli-1', cliente_nome: 'Cliente', telefone: null, nif: null,
  total_devido, dividas: [], prestacoes: [],
})

function mensagemEnviada(...args: Parameters<typeof partilharPagamentoDividaWhatsapp>): string {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  partilharPagamentoDividaWhatsapp(...args)
  const url = String(open.mock.calls[0][0])
  return decodeURIComponent(url.split('?text=')[1])
}

afterEach(() => vi.restoreAllMocks())

describe('partilharPagamentoDividaWhatsapp — mensagem final', () => {
  it('factura liquidada mas cliente ainda com dívida: não diz "totalmente quitada"', () => {
    const msg = mensagemEnviada(divida(0), 1410000, 'KZ', null, 0, null, 'RC0421', extrato(455000))
    expect(msg).not.toContain('Dívida totalmente quitada')
    expect(msg).toContain('Factura FT0421 liquidada.')
    expect(msg).toContain('Ainda tem 455')
  })

  it('factura liquidada e sem mais dívidas: diz "Dívida totalmente quitada"', () => {
    const msg = mensagemEnviada(divida(0), 1410000, 'KZ', null, 0, null, 'RC0421', extrato(0))
    expect(msg).toContain('Dívida totalmente quitada. Obrigado!')
  })

  it('sem extrato: fala só da factura', () => {
    const msg = mensagemEnviada(divida(0), 1410000, 'KZ', null)
    expect(msg).not.toContain('Dívida totalmente quitada')
    expect(msg).toContain('Factura FT0421 liquidada.')
  })

  it('pagamento parcial: agradece sem falar em quitação', () => {
    const msg = mensagemEnviada(divida(100000), 1310000, 'KZ', null, 0, null, null, extrato(555000))
    expect(msg).toContain('Obrigado pela sua preferência!')
    expect(msg).not.toContain('quitada')
  })
})
