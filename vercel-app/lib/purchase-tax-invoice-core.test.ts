import { describe, expect, it } from 'vitest'
import { computeInboundBatchTaxableAmounts } from './inbound-payable-amount'
import type { ItemTaxType } from './income-statement-item-vat'
import { expenseDocumentQualifiesForPp30 } from './expense-document-type'
import {
  displaySellerBranchForUi,
  formatPp30Amount2,
  formatSellerBranch,
  gregorianYmdToBuddhistHint,
  isLikelyTaxInvoiceCopy,
  isTruncatedShopeeInvoiceNo,
  looksLikeJunkSellerName,
  trimPurchaseTaxSellerName,
  parsePurchaseTaxInvoiceVisionPayload,
  purchaseTaxDocMonthMismatch,
  partitionPurchaseTaxReviewForSave,
  purchaseTaxEffectiveClaimMonth,
  resolvePurchaseTaxMonth,
  purchaseTaxCanRelocateClaimMonth,
  purchaseTaxPreservedClaimMonth,
  purchaseTaxReviewRowsInScanOrder,
  sortPurchaseTaxInvoicesForRegister,
  purchaseTaxInvoiceDedupeKey,
  uniquePositiveIds,
  fixOcrInvoiceLetterIPrefix,
  fixOcrInvoiceIdPrefix,
  compactPurchaseInvoiceToken,
  purchaseInvoiceConflictsWithPrior,
  purchaseInvoiceNosAreSameDocument,
  purchaseTaxInvoiceHasExtractedFields,
  purchaseTaxReviewFlags,
  purchaseTaxReviewIsProblem,
  purchaseTaxPp30Compare,
  purchaseTaxVatLooksWrong,
  PURCHASE_TAX_INVOICE_EXCEL_HEADERS,
  SELLER_BRANCH_HQ,
  taxMonthFromDocDate,
  validatePurchaseTaxInvoiceInput,
} from './purchase-tax-invoice-core'
import { buildPurchaseTaxInvoiceThaiAoa } from './purchase-tax-invoice-xlsx'

const taxMap = new Map<string, ItemTaxType>([
  ['TAX', 'taxable'],
  ['EX', 'exempt'],
  ['ZERO', 'zero'],
])

describe('expenseDocumentQualifiesForPp30', () => {
  it('never posts expense documents to PP.30 input VAT', () => {
    expect(expenseDocumentQualifiesForPp30({ documentType: 'tax_invoice' })).toBe(false)
    expect(expenseDocumentQualifiesForPp30({ documentType: 'invoice' })).toBe(false)
    expect(expenseDocumentQualifiesForPp30({ invoiceReceived: true })).toBe(false)
  })
})

describe('computeInboundBatchTaxableAmounts', () => {
  it('excludes VAT-exempt produce from มูลค่า and VAT', () => {
    const r = computeInboundBatchTaxableAmounts(
      [
        { code: 'TAX', qty: 1, unitCost: 100, dateYmd: '2026-07-15' },
        { code: 'EX', qty: 2, unitCost: 50, dateYmd: '2026-07-15' },
      ],
      taxMap
    )
    expect(r.taxableNet).toBe(100)
    expect(r.vatTotal).toBe(7)
    expect(r.exemptNet).toBe(100)
    expect(r.taxableGross).toBe(107)
  })

  it('one inbound invoice aggregates to one taxable total', () => {
    const r = computeInboundBatchTaxableAmounts(
      [
        { code: 'TAX', qty: 2, unitCost: 50, dateYmd: '2026-07-01' },
        { code: 'TAX', qty: 1, unitCost: 20, dateYmd: '2026-07-02' },
      ],
      taxMap
    )
    expect(r.taxableNet).toBe(120)
    expect(r.vatTotal).toBe(8.4)
    expect(r.batchDateYmd).toBe('2026-07-02')
  })
})

describe('purchase tax invoice helpers', () => {
  it('builds unique key per tax entity + invoice + seller TIN', () => {
    expect(purchaseTaxInvoiceDedupeKey('0105566137147', 'IV-1', '0105558123456')).toBe(
      '0105566137147|IV-1|0105558123456'
    )
    expect(purchaseTaxInvoiceDedupeKey('0105566137147', 'iv-1', '0105558123456')).toBe(
      purchaseTaxInvoiceDedupeKey('0105566137147', 'IV-1', '0105558123456')
    )
    expect(purchaseTaxInvoiceDedupeKey('0105566137147', 'IV-1', '0105558123456')).not.toBe(
      purchaseTaxInvoiceDedupeKey('0105568080622', 'IV-1', '0105558123456')
    )
    expect(
      purchaseTaxInvoiceDedupeKey('0105566137147', 'TRSPESPF00-00000-260701-017862', '0105558019581')
    ).toBe(purchaseTaxInvoiceDedupeKey('0105566137147', '260701-017862', '0105558019581'))
    expect(
      purchaseTaxInvoiceDedupeKey('0105566137147', '260821-001305', '0105558019581')
    ).not.toBe(purchaseTaxInvoiceDedupeKey('0105566137147', '260822-001400', '0105558019581'))
    expect(
      purchaseTaxInvoiceDedupeKey('0105566137147', '1V20260818-2330', '0105566137147')
    ).toBe(purchaseTaxInvoiceDedupeKey('0105566137147', 'IV20260818-2330', '0105566137147'))
    expect(
      purchaseTaxInvoiceDedupeKey('0105566137147', 'IV20260818-2330', '0105566137147')
    ).not.toBe(purchaseTaxInvoiceDedupeKey('0105566137147', 'IV20260820-2330', '0105566137147'))
  })

  it('does not treat the same running sequence on different dates as one invoice', () => {
    expect(purchaseInvoiceNosAreSameDocument('1V20260818-2330', '1V20260820-2330')).toBe(false)
    expect(purchaseInvoiceNosAreSameDocument('IV20260818-2330', 'IV20260820-2330')).toBe(false)
    expect(purchaseInvoiceNosAreSameDocument('1V20260818-2330', 'IV20260818-2330')).toBe(true)
    expect(purchaseInvoiceNosAreSameDocument('IV690819-0637', '690819-0637')).toBe(true)
    expect(purchaseInvoiceNosAreSameDocument('IV20260818-2330', '2330')).toBe(false)
    expect(purchaseInvoiceNosAreSameDocument('TRSPEFHMO21189195', 'TRSPEFHMO21189195')).toBe(false)
    expect(purchaseInvoiceNosAreSameDocument('260821-001305', '260821-001305')).toBe(true)
    expect(purchaseInvoiceNosAreSameDocument('260821-001305', '260822-001400')).toBe(false)
    expect(isTruncatedShopeeInvoiceNo('TRSPEFHMO21189195')).toBe(true)
    expect(isTruncatedShopeeInvoiceNo('TRSPEFHM00-00000-260821-001305')).toBe(false)
    expect(
      purchaseInvoiceConflictsWithPrior('TRSPEFHMO21189195', '0105558019581', [
        { invoiceNo: 'TRSPEFHMO21189195', sellerTaxId: '0105558019581' },
      ])
    ).toBe(false)
    expect(
      purchaseInvoiceConflictsWithPrior('1V20260818-2330', '0105566137147', [
        { invoiceNo: '1V20260820-2330', sellerTaxId: '0105566137147' },
      ])
    ).toBe(false)
    expect(
      purchaseInvoiceConflictsWithPrior('1V20260818-2330', '0105566137147', [
        { invoiceNo: 'IV20260818-2330', sellerTaxId: '0105566137147' },
      ])
    ).toBe(true)
  })

  it('keeps unique positive ids for bulk delete', () => {
    expect(uniquePositiveIds(['1', 2, 2, 0, -3, 'x', 4])).toEqual([1, 2, 4])
    expect(uniquePositiveIds([1, 2, 3], 2)).toEqual([1, 2])
  })

  it('restores OCR I→1 on IV/INV/IM prefixes', () => {
    expect(fixOcrInvoiceLetterIPrefix('1V20260820-2330')).toBe('IV20260820-2330')
    expect(fixOcrInvoiceLetterIPrefix('IV20260820-2330')).toBe('IV20260820-2330')
    expect(fixOcrInvoiceLetterIPrefix('1V690819-0637')).toBe('IV690819-0637')
    expect(fixOcrInvoiceLetterIPrefix('1v690819-0627')).toBe('IV690819-0627')
    expect(fixOcrInvoiceLetterIPrefix('lv690819-0637')).toBe('IV690819-0637')
    expect(fixOcrInvoiceLetterIPrefix('1NV-20260524902')).toBe('INV-20260524902')
    expect(fixOcrInvoiceLetterIPrefix('IM20260819011079')).toBe('IM20260819011079')
    expect(fixOcrInvoiceLetterIPrefix('1VR-260812345')).toBe('IVR-260812345')
    expect(fixOcrInvoiceLetterIPrefix('1v-HI652608050053')).toBe('IV-HI652608050053')
    expect(fixOcrInvoiceLetterIPrefix('1V1')).toBe('1V1')
    expect(compactPurchaseInvoiceToken('1016908/00226orto')).toBe('ID16908/00226')
    expect(compactPurchaseInvoiceToken('wit01/08/2026anand10260800007')).toBe('10260800007')
    expect(compactPurchaseInvoiceToken('ID16908/00226')).toBe('ID16908/00226')
    expect(fixOcrInvoiceIdPrefix('1016908/00226')).toBe('ID16908/00226')
    expect(compactPurchaseInvoiceToken('RFTKBKO27082026000023577')).toBe('2026000023577')
    expect(compactPurchaseInvoiceToken('TITKBK008072026000010005')).toBe('TITKBK008072026000010005')
  })

  it('formats seller branch as สำนักงานใหญ่ or สาขา 00001', () => {
    expect(formatSellerBranch('')).toBe(SELLER_BRANCH_HQ)
    expect(formatSellerBranch('HQ')).toBe(SELLER_BRANCH_HQ)
    expect(formatSellerBranch('본점')).toBe(SELLER_BRANCH_HQ)
    expect(formatSellerBranch('지점 1')).toBe('สาขา 00001')
    expect(formatSellerBranch('1')).toBe('สาขา 00001')
    expect(formatSellerBranch('สาขา 00001')).toBe('สาขา 00001')
  })

  it('shows blank for head office and digits only for branch in the UI', () => {
    expect(displaySellerBranchForUi('')).toBe('')
    expect(displaySellerBranchForUi(SELLER_BRANCH_HQ)).toBe('')
    expect(displaySellerBranchForUi('สาขา 00001')).toBe('00001')
    expect(displaySellerBranchForUi('1')).toBe('00001')
  })

  it('takes tax_month from invoice date', () => {
    expect(taxMonthFromDocDate('2026-07-31')).toBe('2026-07')
    expect(resolvePurchaseTaxMonth({ docDate: '2026-07-17' })).toBe('2026-07')
    expect(resolvePurchaseTaxMonth({ docDate: '2026-07-17', taxMonth: '2026-10' })).toBe('2026-10')
  })

  it('relocates an already registered invoice when late-claim month differs', () => {
    expect(
      purchaseTaxCanRelocateClaimMonth({ existingTaxMonth: '2026-10', incomingTaxMonth: '2026-11' })
    ).toBe(true)
    expect(
      purchaseTaxCanRelocateClaimMonth({ existingTaxMonth: '2026-11', incomingTaxMonth: '2026-11' })
    ).toBe(false)
    expect(purchaseTaxCanRelocateClaimMonth({ existingTaxMonth: '2026-10', incomingTaxMonth: '' })).toBe(
      false
    )
  })

  it('keeps a late-claimed tax month when inbound sync omits taxMonth', () => {
    expect(
      purchaseTaxPreservedClaimMonth({
        existingTaxMonth: '2026-11',
        existingDocDate: '2026-10-18',
      })
    ).toBe('2026-11')
    expect(
      purchaseTaxPreservedClaimMonth({
        existingTaxMonth: '2026-10',
        existingDocDate: '2026-10-18',
      })
    ).toBeUndefined()
    expect(
      purchaseTaxPreservedClaimMonth({
        existingTaxMonth: '2026-10',
        existingDocDate: '2026-10-18',
        incomingTaxMonth: '2026-11',
      })
    ).toBe('2026-11')
  })

  it('claims other-month rows into the filing month when claimInFilingMonth is set', () => {
    expect(
      purchaseTaxEffectiveClaimMonth(
        { docDate: '2026-07-17', claimInFilingMonth: true },
        '2026-10'
      )
    ).toBe('2026-10')
    const rows = [
      { docDate: '2026-07-17', skip: false, claimInFilingMonth: true, invoiceNo: 'JUL' },
      { docDate: '2026-07-20', skip: false, claimInFilingMonth: false, invoiceNo: 'KEEP' },
    ]
    const part = partitionPurchaseTaxReviewForSave(rows, '2026-10')
    expect(part.viewMonth).toBe('2026-10')
    expect(part.toSave.map((r) => r.invoiceNo)).toEqual(['JUL'])
    expect(part.leftover.map((r) => r.invoiceNo)).toEqual(['KEEP'])
  })

  it('keeps other-month review rows when saving the lookup month', () => {
    const rows = [
      { docDate: '2026-08-01', skip: false, invoiceNo: 'A' },
      { docDate: '2026-07-08', skip: false, invoiceNo: 'B' },
      { docDate: '2026-07-13', skip: true, invoiceNo: 'C' },
    ]
    const part = partitionPurchaseTaxReviewForSave(rows, '2026-08')
    expect(part.viewMonth).toBe('2026-08')
    expect(part.toSave.map((r) => r.invoiceNo)).toEqual(['A'])
    expect(part.leftover.map((r) => r.invoiceNo)).toEqual(['B', 'C'])
  })

  it('saves the majority month and keeps the rest when lookup has no matching rows', () => {
    const rows = [
      { docDate: '2026-08-01', skip: false, invoiceNo: 'A' },
      { docDate: '2026-08-14', skip: false, invoiceNo: 'B' },
      { docDate: '2026-07-08', skip: false, invoiceNo: 'C' },
    ]
    const part = partitionPurchaseTaxReviewForSave(rows, '2026-09')
    expect(part.viewMonth).toBe('2026-08')
    expect(part.toSave.map((r) => r.invoiceNo)).toEqual(['A', 'B'])
    expect(part.leftover.map((r) => r.invoiceNo)).toEqual(['C'])
  })

  it('saves review rows in PDF page order, not invoice-number order', () => {
    const ordered = purchaseTaxReviewRowsInScanOrder([
      { page: 29, invoiceNo: 'IV-2430' },
      { page: 27, invoiceNo: 'IV-2427' },
      { page: 27, invoiceNo: 'IV-2384' },
      { page: 28, invoiceNo: 'INV-99442' },
    ])
    expect(ordered.map((r) => r.invoiceNo)).toEqual(['IV-2427', 'IV-2384', 'INV-99442', 'IV-2430'])
  })

  it('lists the register by date then save id, not invoice number', () => {
    const ordered = sortPurchaseTaxInvoicesForRegister([
      { id: 155, docDate: '2026-08-25', invoiceNo: 'IV20260825-2427' },
      { id: 150, docDate: '2026-08-25', invoiceNo: 'INV-20260699442' },
      { id: 149, docDate: '2026-08-24', invoiceNo: 'ZZ-LAST-DAY' },
    ])
    expect(ordered.map((r) => r.invoiceNo)).toEqual(['ZZ-LAST-DAY', 'INV-20260699442', 'IV20260825-2427'])
  })

  it('exports the staff 8-column Thai headers', () => {
    expect([...PURCHASE_TAX_INVOICE_EXCEL_HEADERS]).toEqual([
      'ลำดับที่',
      'วันที่ใบกำกับภาษี',
      'เลขที่ใบกำกับภาษี',
      'ชื่อผู้จำหน่าย',
      'เลขผู้เสียภาษี',
      'สำนักงานใหญ่/สาขา',
      'มูลค่า',
      'ภาษีมูลค่าเพิ่ม',
    ])
    const aoa = buildPurchaseTaxInvoiceThaiAoa([
      {
        id: 1,
        storeName: 'CM Office',
        buyerTaxId: '0105566137147',
        taxMonth: '2026-07',
        docDate: '2026-07-15',
        invoiceNo: 'INV-1',
        sellerName: 'Seller Co',
        sellerTaxId: '0105558123456',
        sellerBranch: SELLER_BRANCH_HQ,
        netAmount: 100.5,
        vatAmount: 7.04,
        totalAmount: 107.54,
        source: 'manual',
        inboundBatchId: null,
        attachmentUrls: [],
        memo: '',
      },
    ])
    expect(aoa[0]).toEqual([...PURCHASE_TAX_INVOICE_EXCEL_HEADERS])
    expect(aoa[1]?.[0]).toBe(1)
    expect(aoa[1]?.[1]).toBe('2026-07-15')
  })

  it('exports Excel in date then save-id order like the register', () => {
    const base = {
      storeName: 'CM Office',
      buyerTaxId: '0105566137147',
      taxMonth: '2026-08',
      sellerName: 'Seller Co',
      sellerTaxId: '0105558123456',
      sellerBranch: SELLER_BRANCH_HQ,
      netAmount: 100,
      vatAmount: 7,
      totalAmount: 107,
      source: 'pdf' as const,
      inboundBatchId: null,
      attachmentUrls: [] as string[],
      memo: '',
    }
    const aoa = buildPurchaseTaxInvoiceThaiAoa([
      { ...base, id: 155, docDate: '2026-08-25', invoiceNo: 'IV-2427' },
      { ...base, id: 150, docDate: '2026-08-25', invoiceNo: 'INV-99442' },
      { ...base, id: 149, docDate: '2026-08-24', invoiceNo: 'ZZ-OLD' },
    ])
    expect(aoa.slice(1).map((row) => row[2])).toEqual(['ZZ-OLD', 'INV-99442', 'IV-2427'])
  })

  it('formats PP.30 cards to 2 decimal places', () => {
    expect(formatPp30Amount2(99581.9)).toBe('99,581.90')
    expect(formatPp30Amount2(99.581)).toBe('99.58')
  })

  it('requires 13-digit seller TIN', () => {
    expect(
      validatePurchaseTaxInvoiceInput({
        storeName: 'CM Office',
        buyerTaxId: '0105566137147',
        docDate: '2026-07-15',
        invoiceNo: 'A',
        sellerName: 'X',
        sellerTaxId: '123',
        netAmount: 10,
        vatAmount: 0.7,
      })
    ).toBe('seller_tax_id')
  })

  it('allows exempt invoices with 0 net and 0 VAT', () => {
    expect(
      validatePurchaseTaxInvoiceInput({
        storeName: 'CM Office',
        buyerTaxId: '0105566137147',
        docDate: '2026-07-08',
        invoiceNo: 'INV-20260546501',
        sellerName: 'บริษัท โพลาร์ แบร์ มิชชั่น จำกัด',
        sellerTaxId: '0105559082715',
        netAmount: 0,
        vatAmount: 0,
      })
    ).toBeNull()
  })

  it('treats Seller ID blobs as junk names', () => {
    expect(looksLikeJunkSellerName('ID | 12964955')).toBe(true)
    expect(looksLikeJunkSellerName('!) | 12964955')).toBe(true)
    expect(looksLikeJunkSellerName('163/141 ซอยประชาอุทิศ11 แขวงดอนเมือง')).toBe(true)
    expect(looksLikeJunkSellerName('จำภัต (สำนักงานใหญ่) ต้นฉบับ')).toBe(true)
    expect(looksLikeJunkSellerName('จำกัด')).toBe(true)
    expect(looksLikeJunkSellerName('บริษัท ช้อปปี้ (ประเทศไทย) จำกัด')).toBe(false)
    expect(looksLikeJunkSellerName('find')).toBe(true)
    expect(looksLikeJunkSellerName('fad')).toBe(true)
    expect(looksLikeJunkSellerName('จนกว่า')).toBe(true)
    expect(looksLikeJunkSellerName('บริษัท จีดูบัง (เอเชีย) จำกัด')).toBe(false)
  })

  it('cuts trailing address numbers after จำกัด', () => {
    expect(trimPurchaseTaxSellerName('บริษัท แพนฟุ้ด จำกัด')).toBe('บริษัท แพนฟู้ด จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท ไทตั้น คอม จำกัด (สำนักงานใหญ่) ต้นฉบับ')).toBe(
      'บริษัท ไทตั้น คอม จำกัด'
    )
    expect(trimPurchaseTaxSellerName('จำภัต (สำนักงานใหญ่) ต้นฉบับ')).toBe('จำกัด')
    expect(trimPurchaseTaxSellerName('Sบริษัท ทดสอบ จำกัด')).toBe('บริษัท ทดสอบ จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท แพนฟู้ด จำกัด 523 6 3')).toBe('บริษัท แพนฟู้ด จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท แพนฟูด จำกัด 523 6 3')).toBe('บริษัท แพนฟู้ด จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท แพนฟุด จำกัด')).toBe('บริษัท แพนฟู้ด จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท แพนฟืด จำกัด')).toBe('บริษัท แพนฟู้ด จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท แพนฟูด จำกัด523 6 3')).toBe('บริษัท แพนฟู้ด จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท แพนฟู้ด จำกัด 523638')).toBe('บริษัท แพนฟู้ด จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท สยามอรุณ กรุ๊ป จำกัด F')).toBe('บริษัท สยามอรุณ กรุ๊ป จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท สยามอรุณ กรุ๊ป จำกัด Page 1 of')).toBe(
      'บริษัท สยามอรุณ กรุ๊ป จำกัด'
    )
    expect(trimPurchaseTaxSellerName('เบอรุณ กรุ๊ป จำกัด Page 1 of')).toBe('เบอรุณ กรุ๊ป จำกัด')
    expect(trimPurchaseTaxSellerName('ชนาคารกสิกรไทย จำกัด (มหาชน)')).toBe('ธนาคารกสิกรไทย จำกัด (มหาชน)')
    expect(trimPurchaseTaxSellerName('บริษัท 1. เอ. พี. อินเตอร์เทรด จำกัด')).toBe(
      'บริษัท ซี.เอ.พี.อินเตอร์เทรด จำกัด'
    )
    expect(trimPurchaseTaxSellerName('บริษัท 4.เอ.พี.อินเตอร์เทรด S')).toBe(
      'บริษัท ซี.เอ.พี.อินเตอร์เทรด'
    )
    expect(trimPurchaseTaxSellerName('บริษัท ซี. เอ. พี. อินเตอร์เทรด จำกัด S')).toBe(
      'บริษัท ซี.เอ.พี.อินเตอร์เทรด จำกัด'
    )
    expect(trimPurchaseTaxSellerName('บริษัท พีเอพี แก๊ส วัน จำกัดใบ')).toBe('บริษัท พีเอพี แก๊ส วัน จำกัด')
    expect(trimPurchaseTaxSellerName('บริษัท พีเอพี แก๊ส วัน จำกัดใบกำกับภาษี')).toBe(
      'บริษัท พีเอพี แก๊ส วัน จำกัด'
    )
    expect(trimPurchaseTaxSellerName('S&J GLOBAL CO., LTD. (Head Office)')).toBe('S&J GLOBAL CO., LTD.')
    expect(trimPurchaseTaxSellerName('บริษัท สปริงกรีนอีโวลูชัน จำกัด')).toBe(
      'บริษัท สปริงกรีนอีโวลูชั่น จำกัด'
    )
  })

  it('detects invoice copies to skip', () => {
    expect(isLikelyTaxInvoiceCopy('สำเนา')).toBe(true)
    expect(isLikelyTaxInvoiceCopy('True copy')).toBe(true)
    expect(isLikelyTaxInvoiceCopy('ต้นฉบับ')).toBe(false)
    expect(isLikelyTaxInvoiceCopy('สำเนา สำหรับวางบิล เลขที่ DCI-00-2607/0109')).toBe(false)
  })

  it('explains Buddhist year conversion', () => {
    expect(gregorianYmdToBuddhistHint('2026-07-01')).toContain('2569')
  })

  it('parses vision JSON invoices array and comma money', () => {
    const rows = parsePurchaseTaxInvoiceVisionPayload(`{
      "invoices": [
        {
          "docDate": "2569-07-01",
          "invoiceNo": "INV-20260524902",
          "sellerName": "บริษัท โพลาร์ แบร์ มิชชั่น จำกัด",
          "sellerTaxId": "010-5559-082-715",
          "sellerBranch": "สำนักงานใหญ่",
          "netAmount": "1,440.17",
          "vatAmount": "100.81",
          "isCopy": false
        }
      ]
    }`)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.docDate).toBe('2026-07-01')
    expect(rows[0]?.invoiceNo).toBe('INV-20260524902')
    expect(rows[0]?.sellerTaxId).toBe('0105559082715')
    expect(rows[0]?.netAmount).toBe(1440.17)
    expect(rows[0]?.vatAmount).toBe(100.81)
    expect(purchaseTaxInvoiceHasExtractedFields(rows[0]!)).toBe(true)
  })

  it('parses a single vision object and drops empty pages', () => {
    const one = parsePurchaseTaxInvoiceVisionPayload(
      '{"docDate":"2026-07-01","invoiceNo":"370010726W01098","sellerName":"Kasikorn","sellerTaxId":"0107536000315","netAmount":4.62,"vatAmount":0.32}'
    )
    expect(one[0]?.invoiceNo).toBe('370010726W01098')
    expect(parsePurchaseTaxInvoiceVisionPayload('{"invoices":[{}]}')).toEqual([])
    expect(parsePurchaseTaxInvoiceVisionPayload('not json')).toEqual([])
  })

  it('parses snake_case vision fields and a nested invoice object', () => {
    const rows = parsePurchaseTaxInvoiceVisionPayload(`{
      "invoice": {
        "invoice_no": "IV-9",
        "seller_name": "ABC Co",
        "seller_tax_id": "0105559082715",
        "net_amount": 100,
        "vat_amount": 7
      }
    }`)
    expect(rows[0]?.invoiceNo).toBe('IV-9')
    expect(rows[0]?.sellerName).toBe('ABC Co')
    expect(rows[0]?.sellerTaxId).toBe('0105559082715')
    expect(rows[0]?.netAmount).toBe(100)
    expect(rows[0]?.vatAmount).toBe(7)
  })
})

describe('purchase tax review flags', () => {
  it('flags VAT that is not 7% of net', () => {
    expect(purchaseTaxVatLooksWrong(100, 7)).toBe(false)
    expect(purchaseTaxVatLooksWrong(1440.17, 100.81)).toBe(false)
    expect(purchaseTaxVatLooksWrong(100, 20)).toBe(true)
    expect(purchaseTaxVatLooksWrong(100, 0)).toBe(false)
  })

  it('flags invoice month different from filing month', () => {
    expect(purchaseTaxDocMonthMismatch('2026-07-01', '2026-08')).toBe(true)
    expect(purchaseTaxDocMonthMismatch('2026-08-19', '2026-08')).toBe(false)
  })

  it('flags a 13-digit TIN with a bad checksum', () => {
    expect(
      purchaseTaxReviewFlags(
        { invoiceNo: 'A', sellerTaxId: '0105559082716', docDate: '2026-08-01', netAmount: 100, vatAmount: 7 },
        '2026-08'
      )
    ).toContain('tin')
    expect(
      purchaseTaxReviewFlags(
        { invoiceNo: 'A', sellerTaxId: '0105559082715', docDate: '2026-08-01', netAmount: 100, vatAmount: 7 },
        '2026-08'
      )
    ).not.toContain('tin')
  })

  it('treats incomplete TIN and empty invoice as problems, not skipped copies', () => {
    expect(purchaseTaxReviewIsProblem({ skip: true, invoiceNo: 'A', sellerTaxId: '0105559082715' }, '2026-08')).toBe(false)
    expect(
      purchaseTaxReviewIsProblem(
        { invoiceNo: 'A', sellerTaxId: '123', docDate: '2026-08-01', netAmount: 100, vatAmount: 7 },
        '2026-08'
      )
    ).toBe(true)
    expect(
      purchaseTaxReviewIsProblem(
        { invoiceNo: 'A', sellerTaxId: '0105559082715', docDate: '2026-08-01', netAmount: 100, vatAmount: 7 },
        '2026-08'
      )
    ).toBe(false)
    expect(
      purchaseTaxReviewIsProblem(
        { invoiceNo: 'IVT-1', sellerTaxId: '0105559082715', docDate: '2026-07-01', netAmount: 100, vatAmount: 7 },
        '2026-08'
      )
    ).toBe(false)
    expect(
      purchaseTaxReviewIsProblem(
        { invoiceNo: 'IVT-1', sellerTaxId: '0105559082715', docDate: '2026-07-01', netAmount: '', vatAmount: '' },
        '2026-08'
      )
    ).toBe(true)
    expect(
      purchaseTaxReviewIsProblem(
        { invoiceNo: '6907030', sellerTaxId: '0105550102497', docDate: '2026-07-02', netAmount: 0, vatAmount: 0 },
        '2026-07'
      )
    ).toBe(false)
    expect(
      purchaseTaxReviewFlags(
        { invoiceNo: 'IVT-1', sellerTaxId: '0105559082715', docDate: '2026-07-01', netAmount: 100, vatAmount: 7 },
        '2026-08'
      )
    ).toEqual(['month'])
    expect(
      purchaseTaxReviewIsProblem(
        { invoiceNo: '', sellerTaxId: '0105559082715', docDate: '2026-08-01', netAmount: 100, vatAmount: 7 },
        '2026-08'
      )
    ).toBe(true)
    expect(
      purchaseTaxReviewIsProblem(
        {
          invoiceNo: 'TRSPESPF00-00000-',
          sellerTaxId: '0105558019581',
          docDate: '2026-07-01',
          netAmount: 218.34,
          vatAmount: 15.28,
        },
        '2026-07'
      )
    ).toBe(true)
  })

  it('compares register VAT with PP.30 draft', () => {
    const r = purchaseTaxPp30Compare({
      registerVat: 100.81,
      reviewKeepVat: 7,
      pp30InputVat: 100.81,
      pp30OutputVat: 500,
    })
    expect(r.inSync).toBe(true)
    expect(r.afterSaveVat).toBe(107.81)
    expect(r.payableAfterReview).toBe(392.19)
  })
})
