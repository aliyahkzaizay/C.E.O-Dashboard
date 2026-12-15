import { Link } from "react-router";
import type { ReactNode } from "react";

const publicPages = [
  { id: "about", label: "About" },
  { id: "developers", label: "Developers" },
  { id: "help", label: "Help" },
] as const;

export type PublicPage = typeof publicPages[number]["id"];

function DashboardPreview() {
  return (
    <div className="preview" role="group" aria-label="C.E.O. dashboard preview with sample data">
      <div className="preview-side" aria-hidden="true">
        <b>C.E.O.</b><span className="club">Campus Art Club</span><span className="current">Home</span><span>Members</span><span>Events</span><span>Finance</span>
        <span className="account">Account Pages</span><span>Settings</span><span>Sign out</span>
      </div>
      <div className="preview-main">
        <div className="preview-top">
          <div><h3>Welcome, Jordan</h3><small>Sample data</small></div>
          <div className="preview-actions" aria-hidden="true"><span>Invite Officer</span><span>+ Add Member</span></div>
        </div>
        <div className="metrics">
          <div className="preview-card">Total Members <strong className="metric">24</strong></div>
          <div className="preview-card">Monthly Attendance <strong className="metric">—</strong></div>
          <div className="preview-card">Active Members <strong className="metric">—</strong></div>
          <div className="preview-card">Inactive Members <strong className="metric">—</strong></div>
        </div>
        <div className="preview-cards">
          <div className="preview-card">
            <strong>Your Attendance Report</strong>
            <p className="attendance-empty">Attendance trends are on the way</p>
          </div>
          <div className="preview-card">
            <strong>Finance Summary</strong><small className="preview-balance-label">Current Balance</small><span className="metric">$1,248.56</span>
            <dl><div><dt>Income</dt><dd>$2,150</dd></div><div><dt>Expenses</dt><dd>$901.44</dd></div></dl>
          </div>
          <div className="preview-card">
            <strong>Club Events</strong>
            <div className="event"><small className="event-date">MAR<strong>05</strong></small><div><b>Portfolio review</b><small>Mar 5 · 5 PM · Studio A</small></div></div>
          </div>
          <div className="preview-card">
            <strong>Upcoming Events</strong>
            <div className="event"><small className="event-date">MAR<strong>12</strong></small><div><b>General meeting</b><small>Mar 12 · 6 PM · Union 3202</small></div></div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PublicLayout({ children, page }: { children: ReactNode; page?: PublicPage }) {
  return (
    <div className="public-site">
      <main>{children}</main>
      <footer>
        <nav className="footer" aria-label="More about C.E.O.">
          {publicPages.map(({ id, label }) => (
            <Link key={id} to={`/?page=${id}`} aria-current={page === id ? "page" : undefined}>{label}</Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <PublicLayout>
      <div className="auth-page">
        <section className="intro" aria-labelledby="intro-title">
          <Link className="wordmark" to="/">C.E.O.</Link>
          <div className="intro-copy">
            <h1 id="intro-title">Run your student club from one dashboard.</h1>
            <p>C.E.O. helps college club officers manage their roster, run QR event check-in, track attendance, and plan budgets.</p>
          </div>
          <DashboardPreview />
        </section>
        <section className="form-panel">{children}</section>
      </div>
    </PublicLayout>
  );
}

export function PublicInfoPage({ page, signedIn }: { page: PublicPage; signedIn: boolean }) {
  return (
    <PublicLayout page={page}>
      <div className="about">
        <header>
          <Link className="wordmark" to="/?page=about">C.E.O.</Link>
          <Link to="/">{signedIn ? "Dashboard" : "Sign in"}</Link>
        </header>
        {page === "about" && (
          <>
            <section className="about-hero" aria-labelledby="about-title">
              <div className="about-copy">
                <h1 id="about-title">Built for club officers.</h1>
                <p>Keep your roster, events, and club finances in one place.</p>
                <Link className="primary" to="/?mode=signup">Create an account</Link>
              </div>
              <DashboardPreview />
            </section>
            <div className="features">
              <section><h2>Members</h2><p>Import your roster and find or update member records.</p></section>
              <section><h2>Events</h2><p>Schedule meetings and workshops with a time and location.</p></section>
              <section><h2>Finances</h2><p>Record income and expenses and check your current balance.</p></section>
            </div>
          </>
        )}
        {page === "developers" && (
          <section className="info">
            <h1>Developers</h1>
            <p>C.E.O. is built with React, TypeScript, FastAPI, and Supabase.</p>
            <ul className="developer-list">
              <li><strong>Aliyah Keisha Zaizay</strong><span>Tech Lead / Project Pitch</span></li>
              <li>Isabel Gilchrest</li>
              <li>Ben Joffe</li>
              <li>Madhav Kulkarni</li>
              <li>Olakiite Fatuaksi</li>
            </ul>
            <a href="https://github.com/aliyahkzaizay/C.E.O-Dashboard">View the source on GitHub</a>
          </section>
        )}
        {page === "help" && (
          <section className="info">
            <h1>Help</h1>
            <p><strong>Joining an existing club?</strong> Ask a club owner for an invitation. Open the link and sign in or create an account using the email address on the invitation.</p>
            <p><strong>Starting a club workspace?</strong> Create an account, then choose Create a club in the club selector.</p>
            <Link to="/">Go to sign in</Link>
          </section>
        )}
      </div>
    </PublicLayout>
  );
}
