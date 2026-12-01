/**
 * FY2027 회계 준비 — 계정·바로가기 초안 (올해는 시드·UI만, 강제 인식규칙 변경 없음)
 * Fang 요청: ผังบัญชี + ปุ่มลัด 미리 준비, 실제 사용은 내년 회계연도부터.
 * (프로덕션 재배포 트리거용 메타 — 로직 변경 없음)
 */

export const FY2027_ACCOUNTING_ACTIVATE_FROM = '2027-01-01'

export type Fy2027CoaDraftRow = {
  code: string
  nameKo: string
  nameEn: string
  nameTh: string
  type: 'asset' | 'expense'
  /** bs | pl */
  statement: 'bs' | 'pl'
  normalSide: 'debit' | 'credit'
  pAndLSection?: 'fixed' | 'expense' | null
  status: 'existing' | 'new' | 'clarify'
  noteKo: string
}

/** 초안 코드표 — Fang 확인 후 미세조정 */
export const FY2027_COA_DRAFT: Fy2027CoaDraftRow[] = [
  {
    code: '1160',
    nameKo: '선급금(전도·일반)',
    nameEn: 'Prepayments / advances',
    nameTh: 'เงินจ่ายล่วงหน้า / เงินทดรอง',
    type: 'asset',
    statement: 'bs',
    normalSide: 'debit',
    status: 'existing',
    noteKo: '패티·전도금 등 기존 용도 유지',
  },
  {
    code: '1161',
    nameKo: '임차보증금',
    nameEn: 'Rental / lease deposits',
    nameTh: 'เงินประกันการเช่า',
    type: 'asset',
    statement: 'bs',
    normalSide: 'debit',
    status: 'new',
    noteKo: '환급 가능 보증·มัดจำ 50% 지급 시 (손익 5491 대신)',
  },
  {
    code: '1162',
    nameKo: '공과금선급',
    nameEn: 'Prepaid utilities',
    nameTh: 'ค่าสาธารณูปโภคจ่ายล่วงหน้า',
    type: 'asset',
    statement: 'bs',
    normalSide: 'debit',
    status: 'new',
    noteKo: '내년 인식일 정합 시 선급 공과 임시 보관용(선택)',
  },
  {
    code: '5410',
    nameKo: '임차료',
    nameEn: 'Rent',
    nameTh: 'ค่าเช่า',
    type: 'expense',
    statement: 'pl',
    normalSide: 'debit',
    pAndLSection: 'fixed',
    status: 'existing',
    noteKo: '월 임차료(보증금 아님)',
  },
  {
    code: '5420',
    nameKo: '통신비',
    nameEn: 'Communication / internet',
    nameTh: 'ค่าเน็ต / ค่าสื่อสาร',
    type: 'expense',
    statement: 'pl',
    normalSide: 'debit',
    pAndLSection: 'fixed',
    status: 'existing',
    noteKo: 'ค่าเน็ต 바로가기',
  },
  {
    code: '5430',
    nameKo: '전기료',
    nameEn: 'Electricity',
    nameTh: 'ค่าไฟฟ้า',
    type: 'expense',
    statement: 'pl',
    normalSide: 'debit',
    pAndLSection: 'fixed',
    status: 'existing',
    noteKo: 'ค่าไฟ 바로가기',
  },
  {
    code: '5440',
    nameKo: '수도광열비',
    nameEn: 'Water / gas',
    nameTh: 'ค่าน้ำ / ค่าแก๊ส',
    type: 'expense',
    statement: 'pl',
    normalSide: 'debit',
    pAndLSection: 'fixed',
    status: 'existing',
    noteKo: 'ค่าน้ำ 바로가기',
  },
  {
    code: '5490',
    nameKo: '보험료',
    nameEn: 'Insurance premium',
    nameTh: 'ค่าเบี้ยประกัน',
    type: 'expense',
    statement: 'pl',
    normalSide: 'debit',
    pAndLSection: 'fixed',
    status: 'existing',
    noteKo: '보험료(보험금·보증금과 구분)',
  },
  {
    code: '5491',
    nameKo: '보증금비용(환급불가)',
    nameEn: 'Non-refundable deposit expense',
    nameTh: 'เงินประกันที่ตัดเป็นค่าใช้จ่าย',
    type: 'expense',
    statement: 'pl',
    normalSide: 'debit',
    pAndLSection: 'expense',
    status: 'clarify',
    noteKo: '운영 DB에 이미 있을 수 있음. 내년부터 환급가능분은 1161, 환급불가만 5491',
  },
  {
    code: '5511',
    nameKo: '은행수수료',
    nameEn: 'Bank fees',
    nameTh: 'ค่าธรรมเนียมธนาคาร',
    type: 'expense',
    statement: 'pl',
    normalSide: 'debit',
    pAndLSection: 'expense',
    status: 'new',
    noteKo: '통장 ค่าธรรมเนียม 추천·바로가기',
  },
]

export type Fy2027ShortcutPreset = {
  id: string
  /** UI 라벨 (태국어 우선 — 직원 화면) */
  labelTh: string
  labelKo: string
  labelEn: string
  categoryMain: 'expense'
  accountSubjectCode: string
  memoTh: string
  /** true면 내년 활성화 안내 배지 */
  activateFromFy2027?: boolean
}

/** 지출등록 ปุ่มลัด 초안 */
export const FY2027_EXPENSE_SHORTCUTS: Fy2027ShortcutPreset[] = [
  {
    id: 'sys_net',
    labelTh: 'ค่าเน็ต',
    labelKo: '인터넷',
    labelEn: 'Internet',
    categoryMain: 'expense',
    accountSubjectCode: '5420',
    memoTh: 'ค่าเน็ต',
  },
  {
    id: 'sys_electric',
    labelTh: 'ค่าไฟ',
    labelKo: '전기',
    labelEn: 'Electricity',
    categoryMain: 'expense',
    accountSubjectCode: '5430',
    memoTh: 'ค่าไฟฟ้า',
  },
  {
    id: 'sys_water',
    labelTh: 'ค่าน้ำ',
    labelKo: '수도',
    labelEn: 'Water',
    categoryMain: 'expense',
    accountSubjectCode: '5440',
    memoTh: 'ค่าน้ำประปา',
  },
  {
    id: 'sys_rent',
    labelTh: 'ค่าเช่า',
    labelKo: '임차료',
    labelEn: 'Rent',
    categoryMain: 'expense',
    accountSubjectCode: '5410',
    memoTh: 'ค่าเช่า',
  },
  {
    id: 'sys_deposit50',
    labelTh: 'เงินมัดจำเช่า 50%',
    labelKo: '임차보증 50%',
    labelEn: 'Rent deposit 50%',
    categoryMain: 'expense',
    accountSubjectCode: '1161',
    memoTh: 'เงินประกันการเช่า 50%',
    activateFromFy2027: true,
  },
  {
    id: 'sys_insurance',
    labelTh: 'ค่าเบี้ยประกัน',
    labelKo: '보험료',
    labelEn: 'Insurance',
    categoryMain: 'expense',
    accountSubjectCode: '5490',
    memoTh: 'ค่าเบี้ยประกัน',
  },
  {
    id: 'sys_bank_fee',
    labelTh: 'ค่าธรรมเนียมธนาคาร',
    labelKo: '은행수수료',
    labelEn: 'Bank fee',
    categoryMain: 'expense',
    accountSubjectCode: '5511',
    memoTh: 'ค่าธรรมเนียมธนาคาร',
  },
]

export function fy2027CoaRowsForSeed(): Fy2027CoaDraftRow[] {
  return FY2027_COA_DRAFT.filter((r) => r.status === 'new' || r.status === 'clarify')
}

export function bangkokDateGteActivateFrom(ymd: string): boolean {
  const d = String(ymd || '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= FY2027_ACCOUNTING_ACTIVATE_FROM
}
