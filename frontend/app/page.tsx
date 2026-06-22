import { redirect } from "next/navigation";
import { auth, signOut } from "@/lib/auth";
import { listTransactions } from "@/lib/api";
import { TransactionForm } from "@/components/transaction-form";
import { TransactionTable } from "@/components/transaction-table";
import { Button } from "@/components/ui/button";

export default async function DashboardPage() {
  const session = await auth();
  if (!session) redirect("/login");

  const { transactions, nextCursor, hasMore } = await listTransactions();

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Vessify Finance</h1>
          <p className="text-sm text-muted-foreground">
            Signed in as {session.user?.email}
          </p>
        </div>
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <Button variant="outline" type="submit">
            Sign out
          </Button>
        </form>
      </header>

      <TransactionForm />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Your transactions</h2>
        <TransactionTable
          initialTransactions={transactions}
          initialCursor={nextCursor}
          initialHasMore={hasMore}
        />
      </section>
    </main>
  );
}
