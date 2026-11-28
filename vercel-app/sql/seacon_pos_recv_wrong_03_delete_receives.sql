-- =============================================================================
-- 시콘: POS·배달 정산 입금의 가맹 미수 Receive 오연결 제거
-- - receivable_transactions (ref_type=Receive) 만 삭제
-- - bank_transactions / 분개는 유지 (통장 잔액·현금 분개 유지)
-- - 장기채권(id=975)·선수금 상계·FARWELL 인보이스 수금은 제외
-- ★ 미리보기 01·02 확인 후 실행. 가능하면 심야·마감 후.
-- =============================================================================

BEGIN;

DELETE FROM public.receivable_transactions rt
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
  AND rt.id <> 975
  AND coalesce(rt.memo, '') !~ '선수금 상계'
  AND EXISTS (
    SELECT 1
    FROM public.bank_transactions bt
    WHERE bt.id = rt.bank_transaction_id
      AND (
        coalesce(bt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
        OR coalesce(rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay'
      )
  );

-- bank_id 없는 경우는 위 EXISTS에 안 걸림. memo만으로 POS인 행 추가 삭제
DELETE FROM public.receivable_transactions rt
WHERE rt.store_name = 'CM Seacon Srinakarin'
  AND rt.ref_type = 'Receive'
  AND rt.id <> 975
  AND rt.bank_transaction_id IS NULL
  AND coalesce(rt.memo, '') !~ '선수금 상계'
  AND coalesce(rt.memo, '') ~* 'รับเงินจากการขาย|CHOONGMAN CH|401017334509|401017334517|แกร็บแท็กซี่|Grab|ไลน์ เพย์|LINE Pay|Line Pay';

DO $$ BEGIN
  IF to_regclass('public.sql_applied_log') IS NOT NULL THEN
    INSERT INTO public.sql_applied_log (file_name) VALUES ('seacon_pos_recv_wrong_03_delete_receives.sql')
    ON CONFLICT (file_name) DO UPDATE
    SET last_applied_at = now(), run_count = public.sql_applied_log.run_count + 1;
  END IF;
END $$;

COMMIT;
