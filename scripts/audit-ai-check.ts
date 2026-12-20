/**
 * Marketing-audit 7/7 – élő ellenőrzés: az AI-javaslatok az öt mintaoldalon.
 *
 * A valódi modellt hívja (invokeLLM, a beállított Claude-kulccsal), ezért
 * fizetős és nem fut a CI-ban. Mintaoldalanként kiírja a megmaradt
 * javaslatokat és azt, hány javaslatot dobott el az ellenőrzés (ismeretlen
 * bizonyíték, kitalált szám, webcím vagy e-mail-cím). Ha bármelyik oldalon volt
 * eldobott javaslat, vagy nem jött válasz, 1-es kóddal lép ki.
 *
 * Futtatás:  pnpm audit:ai-check
 */
import "dotenv/config";
import { extractSignals } from "../server/marketingAudit/signals";
import { scoreMarketingAudit } from "../server/marketingAudit/score";
import { AUDIT_FIXTURES, loadFixtureHtml } from "../server/marketingAudit/fixtures";
import { generateAiSuggestions, promptFindings } from "../server/marketingAudit/aiSuggestions";

async function main() {
  let problems = 0;
  for (const f of AUDIT_FIXTURES) {
    const marketing = scoreMarketingAudit(extractSignals(loadFixtureHtml(f.id), f.url), {
      hasSitemap: true, hasRobotsTxt: true, pageSpeedMobile: null, brokenLinkCount: null, jsRendered: false,
    });
    const started = Date.now();
    const res = await generateAiSuggestions(marketing, f.url);
    const ms = Date.now() - started;
    console.log(`\n## ${f.id} (${marketing.score}/100, ${promptFindings(marketing).length} bizonyíték, ${ms} ms)`);
    if (!res) { console.log("  NINCS VÁLASZ (hiba vagy időtúllépés)"); problems++; continue; }
    for (const s of res.suggestions) console.log(`  - [${s.findingId}] ${s.title}: ${s.text}`);
    if (res.rejected > 0) { console.log(`  ELDOBVA: ${res.rejected}`); problems++; }
  }
  console.log(problems === 0 ? "\nRendben: nincs eldobott javaslat." : `\n${problems} mintaoldalon volt gond.`);
  process.exit(problems === 0 ? 0 : 1);
}

main().catch(err => { console.error(err); process.exit(1); });
