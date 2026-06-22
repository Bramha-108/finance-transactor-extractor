"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

const SAMPLE_PLACEHOLDER = `Date: 11 Dec 2025
Description: STARBUCKS COFFEE MUMBAI
Amount: -420.00
Balance after transaction: 18,420.50`;

export function TransactionForm() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<
    { type: "success" | "error"; message: string } | null
  >(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/transactions/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();

      if (!res.ok) {
        setFeedback({ type: "error", message: data.error ?? "Failed to parse transaction." });
        return;
      }

      const confidencePct = Math.round((data.extracted?.confidence ?? 0) * 100);
      setFeedback({
        type: "success",
        message: `Saved "${data.extracted?.merchant ?? "transaction"}" — confidence ${confidencePct}%.`,
      });
      setText("");
      router.refresh();
    } catch {
      setFeedback({ type: "error", message: "Network error. Is the backend running?" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Parse a transaction</CardTitle>
        <CardDescription>
          Paste raw statement text or an SMS-style alert. We'll extract merchant, amount,
          date, balance, and category.
        </CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit}>
        <CardContent className="flex flex-col gap-3">
          <Textarea
            placeholder={SAMPLE_PLACEHOLDER}
            value={text}
            onChange={(e) => setText(e.target.value)}
            required
            minLength={3}
          />
          {feedback && (
            <p className={feedback.type === "success" ? "text-sm text-green-600" : "text-sm text-destructive"}>
              {feedback.message}
            </p>
          )}
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={loading || text.trim().length < 3}>
            {loading ? "Parsing…" : "Parse & Save"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
