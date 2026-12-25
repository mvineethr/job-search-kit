import Link from 'next/link';
import AppShowcase from '@/components/AppShowcase';
import WritingDemo from '@/components/WritingDemo';
import { REPO_URL } from '@/lib/site';
import { enabledProviders } from '@/lib/auth-server';
import { STARTER_COMPANIES } from '@/lib/starter-companies';

// Facts about the product, read from the code where they can be. No user counts or outcome
// claims: we have no history yet, and copy states only what the code does.
const FACTS = [
  { value: String(STARTER_COMPANIES.length), label: 'companies ready to follow on day one, and you can add your own' },
  { value: '3', label: 'job board types read every day: Greenhouse, Lever and Ashby' },
  { value: '0', label: 'numbers made up. Every figure on a tailored résumé is checked against yours' },
  { value: 'Free', label: 'and open source under the MIT licence' },
];

const STEPS = [
  {
    n: '1',
    title: 'Build your profile once',
    body: 'Start from a résumé, a LinkedIn export, or a few questions. The app drafts the roles and nearby roles to search for, and you can edit them.',
  },
  {
    n: '2',
    title: 'See openings that fit',
    body: 'Follow companies and get their new postings each morning, with pay when the posting lists it. Never estimated.',
  },
  {
    n: '3',
    title: 'Know where you stand',
    body: 'A fit score from 0 to 100, worked out from quotes in your own résumé. Every requirement shows why it counts or what is missing.',
  },
  {
    n: '4',
    title: 'Tailor, then apply yourself',
    body: 'A tailored résumé and cover letter for each job, in one folder. You submit on the company’s page, so nothing goes out without you.',
  },
];

const TOOLS = [
  { title: 'Résumé review', body: 'A diagnosis first: what is vague, what is missing, what a tracking system will trip on. Apply fixes one click at a time.' },
  { title: 'Résumé editor', body: 'Edit in place, drag bullets and roles, undo, and get rewrites that add no number, name or result your line lacks.' },
  { title: 'Cover letters', body: 'Built from your résumé and the posting, with the gaps it could not fill listed for you.' },
  { title: 'LinkedIn fixer', body: 'A new headline, About and experience drawn from your résumé and profile, never from thin air.' },
  { title: 'Cold email', body: 'A short note to a recruiter or hiring manager, built from your résumé, with any number you did not write flagged.' },
  { title: 'ATS check', body: 'Upload a PDF and read the plain text a tracking system pulls out of it.' },
];

const INTEGRATIONS = [
  { title: 'Word and PDF', body: 'Export a résumé as .docx or a single-column PDF.', soon: false },
  { title: 'LinkedIn export', body: 'Start from the zip LinkedIn gives you, or a profile PDF.', soon: false },
  { title: 'Google sign-in', body: 'Or an email and password.', soon: false },
  { title: 'MCP server', body: 'Use the same prompts from your own AI assistant.', soon: true },
];

/** The home page for people who are not signed in. */
export default function Landing() {
  // Only advertise Google when this deployment has it configured, like AuthForm does.
  const google = enabledProviders().google;
  const integrations = INTEGRATIONS.filter((i) => i.title !== 'Google sign-in' || google);
  return (
    <div className="landing">
      <section className="land-hero wrap">
        <div className="land-hero-text">
          <p className="land-kicker">Free and open source</p>
          <h1>Find jobs that fit, tailor your résumé, and never claim what you did not do</h1>
          <p className="sub">
            Follow companies, see new openings each morning with a fit score you can check, and get a
            tailored résumé and cover letter for each one. Where a number is missing, it says so instead
            of making one up.
          </p>
          <div className="land-cta">
            <Link href="/signup" className="btn btn-primary">Create a free account</Link>
            <Link href="/login" className="btn">Sign in</Link>
          </div>
        </div>
        <AppShowcase />
      </section>

      <section className="land-facts" aria-label="About the app">
        <div className="wrap land-facts-grid">
          {FACTS.map((f) => (
            <div key={f.label} className="land-fact">
              <strong className="tnum">{f.value}</strong>
              <span>{f.label}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="wrap">
        <section className="sec land-sec">
          <div className="land-sec-head">
            <h2>From profile to application in four steps</h2>
            <p>One profile feeds everything. You stay in charge of what gets sent.</p>
          </div>
          <ol className="land-steps">
            {STEPS.map((s) => (
              <li key={s.n} className="card land-step">
                <span className="land-step-n tnum">{s.n}</span>
                <strong>{s.title}</strong>
                <span>{s.body}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="sec land-sec land-split">
          <div className="land-sec-head">
            <h2>Honest by design, checked in code</h2>
            <p>
              AI writing tools tend to pad a résumé with skills from the posting and numbers that sound
              good. Here every tailored résumé goes through a check after the AI writes it.
            </p>
            <ul className="land-checks">
              <li>Skills you never wrote down are removed, and you see which ones.</li>
              <li>Numbers and employers not in your résumé are flagged before you send anything.</li>
              <li>Bullets the AI dropped are put back word for word.</li>
              <li>The fit score is arithmetic on quotes from your résumé, not a guess from the AI.</li>
            </ul>
          </div>
          <WritingDemo />
        </section>

        <section className="sec land-sec">
          <div className="land-sec-head"><h2>Everything else in the kit</h2></div>
          <div className="entries">
            {TOOLS.map((u) => (
              <div key={u.title} className="entry">
                <strong>{u.title}</strong>
                <span>{u.body}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="sec land-sec">
          <div className="land-sec-head"><h2>Works with</h2></div>
          <div className="entries">
            {integrations.map((i) => (
              <div key={i.title} className={i.soon ? 'entry entry-soon' : 'entry'}>
                <strong>
                  {i.title} {i.soon && <span className="tag tag-soon">Planned</span>}
                </strong>
                <span>{i.body}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="card land-final">
          <div>
            <h2>Free to use, and every prompt is public</h2>
            <p>No paid plan. Read the code, or run it on your own server with your own model key.</p>
          </div>
          <div className="land-cta">
            <Link href="/signup" className="btn btn-primary">Create a free account</Link>
            <a href={REPO_URL} className="btn">Source code</a>
          </div>
        </section>
      </div>
    </div>
  );
}
