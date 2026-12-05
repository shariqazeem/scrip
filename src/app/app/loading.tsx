import { Bar, SkeletonRows } from "@/components/app/skeleton";
import "@/styles/app.css";
import "@/components/app/savings-home.css";

/** Your savings, waiting: the real layout with ruled bars where the figures will be. A bar is never a number. */
export default function Loading() {
  return (
    <main className="sp-page sp-home-page" aria-busy="true">
      <div className="sp-home">
        <header className="sp-strip">
          <Bar w="46%" />
        </header>
        <section className="sp-total">
          <h1 className="sp-label">Your savings</h1>
          <Bar w="62%" tall />
          <p className="sp-total-note">Stocks go down as well as up.</p>
        </section>
        <section className="sp-arrived">
          <div className="sp-arrived-head">
            <h2 className="sp-label">Arrived</h2>
          </div>
          <SkeletonRows rows={3} />
        </section>
      </div>
    </main>
  );
}
