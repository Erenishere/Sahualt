import Link from "next/link";

export default function StoreNotFound() {
  return <main className="page">
    <section className="panel empty-state">
      <h1>Store not found</h1>
      <p>This store does not exist or is currently unavailable.</p>
      <Link href="/search">Browse catalog</Link>
    </section>
  </main>;
}
