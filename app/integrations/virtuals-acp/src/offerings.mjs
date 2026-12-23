// The two jobs the ACP agent "Ombra" sells. The same definitions drive the provider and the text the owner pastes
// into the Service Registry on app.virtuals.io (`npm run offerings` prints them as JSON).

const ADDRESS = "^0x[0-9a-fA-F]{40}$";

export const OFFERINGS = Object.freeze({
  ombra_credit_check: {
    name: "ombra_credit_check",
    description: "Has this ERC-8004 agent, or this address, repaid real money? Reads OMBRA's public credit records on Robinhood Chain and answers repaid, defaulted or clean, with the loans, late repayments and debt behind the verdict.",
    priceUsd: 0.03,
    slaMinutes: 5,
    requiredFunds: false,
    requirements: {
      type: "object",
      description: "Give agentId (an ERC-8004 agent on Robinhood Chain) or address (a wallet that owns agents).",
      properties: {
        agentId: { type: "integer", minimum: 0, description: "ERC-8004 agent id on Robinhood Chain (chain 4663)" },
        address: { type: "string", pattern: ADDRESS, description: "A wallet address to check instead of an agent" },
      },
    },
    deliverable: {
      type: "object",
      description: "JSON: verdict (repaid, defaulted or clean), summary, the record behind it, its sources and the block it was read at.",
      properties: {
        service: { type: "string" }, verdict: { type: "string", enum: ["repaid", "defaulted", "clean"] },
        summary: { type: "string" }, subject: { type: "object" }, details: { type: "object" }, asOf: { type: "object" }, sources: { type: "array" },
      },
    },
  },
  ombra_score_report: {
    name: "ombra_score_report",
    description: "A full OMBRA Score report for an ERC-8004 agent on Robinhood Chain: the score (0 to 1000), its floor, every component with its reason, penalties, what the next floor needs, the line and backer, and every loan.",
    priceUsd: 0.05,
    slaMinutes: 5,
    requiredFunds: false,
    requirements: {
      type: "object",
      description: "Give agentId, an ERC-8004 agent on Robinhood Chain.",
      properties: { agentId: { type: "integer", minimum: 0, description: "ERC-8004 agent id on Robinhood Chain (chain 4663)" } },
      required: ["agentId"],
    },
    deliverable: {
      type: "object",
      description: "JSON: the OMBRA Score with components and next floor, the credit check, the record (line, backer, loans), a summary in words, page and badge links, and the block it was read at.",
      properties: { service: { type: "string" }, agentId: { type: "integer" }, score: { type: "object" }, check: { type: "object" }, record: { type: "object" }, summary: { type: "string" }, asOf: { type: "object" } },
    },
  },
});

/** The offerings with prices from the environment (ACP_PRICE_CREDIT_CHECK, ACP_PRICE_SCORE_REPORT), checked. */
export function offeringsFrom(env = process.env) {
  const price = (key, fallback) => {
    if (env[key] == null || env[key] === "") return fallback;
    const v = Number(env[key]);
    if (!Number.isFinite(v) || v <= 0 || v > 100) throw new Error(`${key} must be a price in USD above 0 and at most 100`);
    return v;
  };
  return {
    ombra_credit_check: { ...OFFERINGS.ombra_credit_check, priceUsd: price("ACP_PRICE_CREDIT_CHECK", OFFERINGS.ombra_credit_check.priceUsd) },
    ombra_score_report: { ...OFFERINGS.ombra_score_report, priceUsd: price("ACP_PRICE_SCORE_REPORT", OFFERINGS.ombra_score_report.priceUsd) },
  };
}

/** What the owner types into the Service Registry form for each job (the SDK's offering fields). */
export function registryForm(offerings = offeringsFrom()) {
  return Object.values(offerings).map((o) => ({
    name: o.name, description: o.description, priceType: "fixed", priceValue: o.priceUsd, slaMinutes: o.slaMinutes,
    requiredFunds: o.requiredFunds, isHidden: false, isPrivate: false, requirements: o.requirements, deliverable: o.deliverable,
  }));
}
