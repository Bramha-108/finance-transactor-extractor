"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Transaction } from "@/lib/api";

function formatMoney(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(amount);
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "—";
  const day = String(d.getUTCDate()).padStart(2, "0");
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export function TransactionTable({
  initialTransactions,
  initialCursor,
  initialHasMore,
}: {
  initialTransactions: Transaction[];
  initialCursor: string | null;
  initialHasMore: boolean;
}) {
  const [rows, setRows] = useState(initialTransactions);
  const [cursor, setCursor] = useState(initialCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setRows(initialTransactions);
    setCursor(initialCursor);
    setHasMore(initialHasMore);
  }, [initialTransactions, initialCursor, initialHasMore]);

  async function loadMore() {
    if (!cursor) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ cursor, limit: "20" });
      const res = await fetch(`/api/transactions?${params.toString()}`);
      const data = await res.json();
      setRows((prev) => [...prev, ...data.transactions]);
      setCursor(data.nextCursor);
      setHasMore(data.hasMore);
    } finally {
      setLoading(false);
    }
  }

  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center">
        No transactions yet. Parse one above to get started.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Merchant</TableHead>
            <TableHead>Category</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="text-right">Balance</TableHead>
            <TableHead className="text-right">Confidence</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((t) => (
            <TableRow key={t.id}>
              <TableCell>{formatDate(t.date)}</TableCell>
              <TableCell>{t.merchant ?? "—"}</TableCell>
              <TableCell>{t.category ?? "—"}</TableCell>
              <TableCell
                className={`text-right ${t.direction === "debit" ? "text-destructive" : "text-green-600"}`}
              >
                {t.direction === "debit" ? "-" : "+"}
                {formatMoney(t.amount)}
              </TableCell>
              <TableCell className="text-right">{t.balance != null ? formatMoney(t.balance) : "—"}</TableCell>
              <TableCell className="text-right">{Math.round(t.confidence * 100)}%</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {hasMore && (
        <Button variant="outline" onClick={loadMore} disabled={loading} className="self-center">
          {loading ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  );
}
