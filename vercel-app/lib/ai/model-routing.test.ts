import { describe, expect, it } from "vitest"
import { isModelUnavailableError, pickErpAskModel } from "@/lib/ai/model-routing"

const env = { OPENAI_ERP_AI_MODEL: "small", OPENAI_ERP_AI_MODEL_ADVANCED: "big" }
const base = { intent: "qa" as const, historyTurns: 0, allStores: false }

describe("pickErpAskModel", () => {
  it("단순 조회는 빠른 모델", () => {
    const c = pickErpAskModel({ ...base, query: "오늘 실롬 출근 몇 명?" }, env)
    expect(c).toMatchObject({ tier: "fast", model: "small", fallbackModel: null })
  })

  it("비교·원인 분석은 상위 모델, 실패 시 빠른 모델로 재시도", () => {
    const c = pickErpAskModel({ ...base, query: "지난주 대비 매출이 왜 떨어졌어?" }, env)
    expect(c).toMatchObject({ tier: "advanced", model: "big", fallbackModel: "small" })
  })

  it("정정 요청·리포트 의도·여러 주제도 상위 모델", () => {
    expect(pickErpAskModel({ ...base, query: "그거 틀렸어 다시 확인해" }, env).tier).toBe("advanced")
    expect(pickErpAskModel({ ...base, intent: "reporting", query: "매출" }, env).tier).toBe("advanced")
    expect(pickErpAskModel({ ...base, query: "매출이랑 근태 같이 보여줘" }, env).tier).toBe("advanced")
  })

  it("OPENAI_ERP_AI_ROUTING=off 이면 항상 빠른 모델", () => {
    const c = pickErpAskModel({ ...base, query: "원인 분석해줘" }, { ...env, OPENAI_ERP_AI_ROUTING: "off" })
    expect(c.tier).toBe("fast")
  })
})

describe("isModelUnavailableError", () => {
  it("모델 관련 400/404만 재시도 대상", () => {
    expect(isModelUnavailableError(new Error("OpenAI error (404): The model `big` does not exist"))).toBe(true)
    expect(isModelUnavailableError(new Error("OpenAI error (429): rate limit"))).toBe(false)
  })
})
