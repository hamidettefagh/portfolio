import { Rule } from "@/components/primitives/Rule";
import { ReceiptTag } from "@/components/receipts/Receipts";

// About: what the job is, where the time goes, and how I work.

// Estimated share of working time by kind of work, largest first. The basis is
// in the caption under the chart. The same six figures are in the site agent's
// fact sheet (src/lib/agent-system.ts), so change both together.
const TIME_SPLIT = [
  { work: "Customer calls, with prep and follow-up", share: 25 },
  { work: "Debugging", share: 20 },
  { work: "Building", share: 20 },
  { work: "Design", share: 15 },
  { work: "Helping other teams", share: 15 },
  { work: "Reviewing others’ work", share: 5 },
];
const LARGEST_SHARE = Math.max(...TIME_SPLIT.map((t) => t.share));

// In the order an engagement runs, first call to handoff.
const HOW_I_WORK = [
  {
    num: "01",
    title: "Start with the real thing",
    text: "A diagram shows what someone meant to build. The system shows what they built. So I ask for the agent itself before the first working session, and I build only what their data can support.",
  },
  {
    num: "02",
    title: "Say when it shouldn’t be an agent",
    text: "If a form and a rule will do the job, that is what I recommend. I lose that argument sometimes.",
  },
  {
    num: "03",
    title: "Change one thing at a time",
    text: "My first theory is wrong often enough to plan for it. So I time each step and change one thing before I name a cause.",
  },
  {
    num: "04",
    title: "Leave something they can run",
    text: "I’m done when the customer’s team can run it without me. If they can’t run a test after I’ve gone, it was the wrong test.",
  },
];

export function AboutSection() {
  const pCls =
    "text-body leading-body text-ink-900 max-w-(--measure-body) mt-0 mb-5";
  return (
    <section className="pt-12 scroll-mt-[84px]" id="about">
      <div className="mb-8">
        <Rule label="About" source="static" />
        <h2 className="font-display font-bold text-h2 tracking-heading leading-[1.05] mt-6 mb-0">
          What I do all week
        </h2>
      </div>
      <div>
        <p className={pCls}>
          I&rsquo;m a Distinguished Forward Deployed Engineer at Salesforce.
          Other teams bring me in for the hardest parts of an agent build. My
          specialty is voice agents and the phone systems they run on.
        </p>
        <p className={pCls}>
          The work is hands-on. I build and debug inside the customer&rsquo;s
          own system, and I&rsquo;m on the calls where the decisions get made.
        </p>
        <p className={pCls}>
          I hold the Claude Certified Architect certification, 17 Salesforce
          certifications, and a professional certificate from MIT xPRO. Based in
          Los Angeles.
        </p>

        {/* One whole split into six parts, drawn as ranked bars on one
            baseline so the parts can be compared. Every bar carries its name
            and its figure as text, so the list reads the same without the
            bars, and nothing here depends on hover. */}
        <figure className="mt-10 mb-0 mx-0 max-w-[720px]">
          <Rule label="Where the time goes" />
          <dl className="mt-3 mb-0">
            {TIME_SPLIT.map((t) => (
              <div
                key={t.work}
                className="grid grid-cols-[minmax(0,17.5rem)_minmax(0,1fr)] items-center gap-x-6 gap-y-[6px] py-[11px] border-b border-line-1 [@media(max-width:620px)]:grid-cols-1"
              >
                <dt className="text-small leading-tight text-ink-900">
                  {t.work}
                </dt>
                <dd className="m-0 flex items-center gap-[10px]">
                  <span
                    className="block h-[8px] flex-none rounded-r-[4px] bg-accent-500 forced-colors:bg-[CanvasText]"
                    style={{
                      width: `calc((100% - 46px) * ${t.share / LARGEST_SHARE})`,
                    }}
                    aria-hidden="true"
                  ></span>
                  <span className="font-mono text-mono text-ink-700">
                    {t.share}%
                  </span>
                </dd>
              </div>
            ))}
          </dl>
          <figcaption className="mt-4 text-small leading-tight text-ink-500 max-w-[62ch]">
            An estimate of my working time. It comes from 206 of my own work
            messages, October 23 to December 22, 2026, sorted by the kind of
            work. Building is adjusted up, because heads-down work leaves few
            messages.
            <ReceiptTag
              kind="estimate"
              note="Judged from 206 of my own work messages over two months, not a time sheet"
            />
          </figcaption>
        </figure>

        <div className="mt-10 max-w-[720px]">
          <Rule label="How I work" />
          <div className="mt-3 grid gap-0">
            {HOW_I_WORK.map((p) => (
              <div
                key={p.num}
                className="grid grid-cols-[40px_1fr] gap-5 py-5 border-b border-line-1"
              >
                <span className="font-mono text-mono text-accent-600 tracking-mono pt-[2px]">
                  {p.num}
                </span>
                <p className="text-small leading-tight text-ink-700 m-0 max-w-[58ch]">
                  <strong className="text-ink-900 font-semibold block mb-[3px] text-[16px]">
                    {p.title}
                  </strong>
                  {p.text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
