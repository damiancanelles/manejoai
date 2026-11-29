import { Link } from 'react-router-dom';
import LogoMark from '../components/LogoMark';
import LegalFooter from '../components/LegalFooter';
import { SUPPORT_EMAIL } from '../lib/support';

// ============================================================================
// Drafted terms - real text for every section, but the four items below are
// legal-identity facts only the business owner can fill in (which entity is
// actually selling manejoai, under which state's law, from which address),
// plus the date this takes effect. Have a lawyer glance over this before
// flipping IS_DRAFT to false - that's what removes the yellow "draft" banner.
//
// Same approach as Privacy.tsx: static English, not run through i18n, so
// there's one authoritative version.
// ============================================================================
const IS_DRAFT = true;
const EFFECTIVE_DATE = '[FILL IN: effective date]';
const COMPANY_LEGAL_NAME = '[FILL IN: legal name of the company that sells manejoai]';
const GOVERNING_LAW_STATE = '[FILL IN: state, e.g. Georgia]';
const MAILING_ADDRESS = '[FILL IN: mailing address]';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-lg font-semibold text-slate-900">{title}</h2>
      <div className="space-y-3 text-sm leading-relaxed text-slate-600">{children}</div>
    </section>
  );
}

function FillIn({ children }: { children: React.ReactNode }) {
  return <p className="rounded border border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-amber-800">[FILL IN: {children}]</p>;
}

export default function Terms() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-4">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark size={28} />
            <span className="text-lg font-bold tracking-tight text-slate-900">manejoai</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        {IS_DRAFT && (
          <div className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <strong>Draft.</strong> These Terms of Service are a placeholder and are not yet in effect.
          </div>
        )}

        <h1 className="text-2xl font-bold text-slate-900">Terms of Service</h1>
        <p className="mt-1 text-sm text-slate-500">Effective {EFFECTIVE_DATE}</p>

        <p className="mt-6 text-sm leading-relaxed text-slate-600">
          These Terms of Service govern your use of manejoai, provided by {COMPANY_LEGAL_NAME}. Our{' '}
          <Link to="/privacy" className="text-indigo-600 hover:underline">
            Privacy Policy
          </Link>{' '}
          explains how we handle your data.
        </p>

        <Section title="1. Accounts">
          <p>
            You must provide accurate information when you sign up and keep your login details confidential. You're
            responsible for all activity under your account, including any staff ("Admin"/"Staff") or crew accounts
            your business creates and adds. Each business's data is only visible to the users that business adds -
            manejoai doesn't share one business's customers, jobs, or invoices with another.
          </p>
          <p>
            You must be at least 18 years old and able to form a binding contract to create an account. You're
            responsible for deactivating any staff or crew member who should no longer have access.
          </p>
        </Section>

        <Section title="2. Free trial">
          <p>
            New accounts get a free trial (shown in the app at sign-up) with full access to the plan they signed up
            for. If no paid plan is added before the trial ends, the account is locked - your data isn't deleted, but
            you won't be able to use the app until you subscribe. We may change the length of the trial for new
            sign-ups at any time without notice.
          </p>
        </Section>

        <Section title="3. Plans, billing and price changes">
          <p>
            manejoai is billed monthly in advance through Stripe, our payment processor. Plans and prices are shown
            in the app at checkout; subscribing authorizes us to charge your payment method automatically each month
            until you cancel. If a payment fails, Stripe will retry it automatically; if it keeps failing, your
            account may be locked the same way an expired trial is, until the payment method is fixed.
          </p>
          <p>
            We'll give you at least 30 days' notice by email before any price increase takes effect on your account.
            You're responsible for any sales, use, or similar taxes required by law, which Stripe may calculate and
            add to your invoice where applicable.
          </p>
        </Section>

        <Section title="4. Cancellation and refunds">
          <p>
            You can cancel anytime from the Billing page in the app, which opens Stripe's billing portal. Cancellation
            takes effect at the end of your current billing period - you keep access until then, and we don't charge
            you again after that. We don't provide refunds for partial months already paid for, except where required
            by law.
          </p>
        </Section>

        <Section title="5. Your data">
          <p>
            Your business owns the customer, job, quote, invoice, and payment data you enter into manejoai. We only
            use it to provide the service to you (store it, display it back to you, send emails/reminders on your
            behalf, and process AI assistant requests on the Pro plan) - see our{' '}
            <Link to="/privacy" className="text-indigo-600 hover:underline">
              Privacy Policy
            </Link>{' '}
            for the details of what's collected and how it's used.
          </p>
          <p>
            If you close your account, contact us and we'll delete your business's data within a reasonable time,
            except where we're required to keep records (for example, completed billing records) for longer.
          </p>
        </Section>

        <Section title="6. Acceptable use">
          <p>
            You agree not to use manejoai to send spam or unsolicited bulk email, to store or transmit unlawful,
            abusive, or infringing content, to attempt to access another business's data, or to interfere with or
            overload the service. We may suspend or terminate an account that violates this section.
          </p>
        </Section>

        <Section title="7. Emails sent on your behalf">
          <p>
            manejoai sends invoices, payment reminders, and other transactional emails to your customers on your
            business's behalf and in your business's name. You're responsible for making sure you have the right to
            email the recipients you enter into the system, and for the accuracy of what's sent (amounts, customer
            names, and similar details come from what you enter).
          </p>
        </Section>

        <Section title="8. AI features">
          <p>
            The Pro plan's AI assistant and AI-assisted job-report parsing use a third-party AI model to suggest
            text, match records, or propose changes. AI output can be wrong or incomplete - review anything it
            suggests before relying on it, especially proposed changes to invoices, quotes, or customer records
            (which, as noted in the app, only take effect once you approve them).
          </p>
        </Section>

        <Section title="9. Availability and changes to the service">
          <p>
            We aim to keep manejoai available and reliable, but we don't guarantee uninterrupted or error-free
            service. We may add, change, or remove features over time, and may perform maintenance that temporarily
            affects availability.
          </p>
        </Section>

        <Section title="10. Disclaimers and limitation of liability">
          <p>
            manejoai is provided "as is" and "as available," without warranties of any kind, express or implied,
            including warranties of merchantability, fitness for a particular purpose, and non-infringement, to the
            maximum extent permitted by law.
          </p>
          <p>
            To the maximum extent permitted by law, {COMPANY_LEGAL_NAME} will not be liable for any indirect,
            incidental, special, consequential, or punitive damages, or any loss of profits, revenue, data, or
            business opportunity, arising from your use of manejoai. Our total liability for any claim relating to
            the service will not exceed the amount you paid us in the 12 months before the claim arose.
          </p>
        </Section>

        <Section title="11. Governing law">
          <FillIn>
            these Terms are governed by the laws of {GOVERNING_LAW_STATE}, without regard to conflict-of-law rules,
            and disputes will be handled in the state or federal courts located in {GOVERNING_LAW_STATE}
          </FillIn>
        </Section>

        <Section title="12. Changes to these terms">
          <p>
            We may update these Terms from time to time. If we make a material change, we'll update the effective
            date above and notify active accounts by email before the change takes effect. Continuing to use
            manejoai after a change takes effect means you accept the updated Terms.
          </p>
        </Section>

        <Section title="13. Contact">
          <p>
            Questions about these terms:{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-indigo-600 hover:underline">
              {SUPPORT_EMAIL}
            </a>
          </p>
          <p>{MAILING_ADDRESS}</p>
        </Section>
      </main>

      <LegalFooter />
    </div>
  );
}
