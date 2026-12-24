"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useLanguage } from "@/components/i18n/language-provider";
import { Card } from "@/components/ui/card";
import { InfoTooltip } from "@/components/ui/info-tooltip";

type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph" | "quote" | "code"; text: string }
  | { type: "list"; ordered: boolean; items: string[] };

function parseMarkdown(markdown: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const lines = markdown.split(/\r?\n/);
  let paragraph: string[] = [];
  let listItems: string[] = [];
  let listOrdered = false;
  let codeLines: string[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ type: "paragraph", text: paragraph.join(" ") });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (listItems.length) {
      blocks.push({ type: "list", ordered: listOrdered, items: listItems });
      listItems = [];
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      flushParagraph();
      flushList();
      if (codeLines) {
        blocks.push({ type: "code", text: codeLines.join("\n") });
        codeLines = null;
      } else {
        codeLines = [];
      }
      continue;
    }
    if (codeLines) {
      codeLines.push(line);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({
        type: "heading",
        level: heading[1].length as 1 | 2 | 3,
        text: heading[2],
      });
      continue;
    }

    const unordered = /^\s*[-*]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (unordered || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (listItems.length && listOrdered !== isOrdered) flushList();
      listOrdered = isOrdered;
      listItems.push((unordered ?? ordered)![1]);
      continue;
    }

    flushList();
    if (line.startsWith(">")) {
      flushParagraph();
      blocks.push({ type: "quote", text: line.replace(/^>\s?/, "") });
      continue;
    }
    paragraph.push(line.trim());
  }

  flushParagraph();
  flushList();
  if (codeLines) blocks.push({ type: "code", text: codeLines.join("\n") });
  return blocks;
}

export function AboutContent({ methodology }: { methodology: string | null }) {
  const { t } = useLanguage();
  const blocks = useMemo(
    () => (methodology ? parseMarkdown(methodology) : []),
    [methodology],
  );

  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
          {t("aboutEyebrow")}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          {t("aboutTitle")}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">
          {t("aboutDescription")}
        </p>
      </header>

      <Card className="space-y-5">
        {methodology ? (
          <article lang="en" className="space-y-4">
            {blocks.map((block, index) => {
              if (block.type === "heading") {
                const Heading = `h${block.level}` as "h1" | "h2" | "h3";
                return (
                  <Heading
                    key={`heading-${index}`}
                    className="text-lg font-semibold text-ink"
                  >
                    {block.text}
                  </Heading>
                );
              }
              if (block.type === "list") {
                const List = block.ordered ? "ol" : "ul";
                return (
                  <List
                    key={`list-${index}`}
                    className={`space-y-2 pl-5 text-sm leading-6 text-muted ${
                      block.ordered ? "list-decimal" : "list-disc"
                    }`}
                  >
                    {block.items.map((item, itemIndex) => (
                      <li key={itemIndex}>{item}</li>
                    ))}
                  </List>
                );
              }
              if (block.type === "code") {
                return (
                  <pre
                    key={`code-${index}`}
                    className="overflow-x-auto rounded-xl bg-canvas p-4 text-xs leading-5 text-ink"
                  >
                    <code>{block.text}</code>
                  </pre>
                );
              }
              if (block.type === "quote") {
                return (
                  <blockquote
                    key={`quote-${index}`}
                    className="border-l-2 border-brand pl-4 text-sm leading-6 text-muted"
                  >
                    {block.text}
                  </blockquote>
                );
              }
              return (
                <p
                  key={`paragraph-${index}`}
                  className="text-sm leading-7 text-muted"
                >
                  {block.text}
                </p>
              );
            })}
          </article>
        ) : (
          <div className="rounded-xl border border-dashed border-line bg-canvas/50 p-5">
            <p className="text-sm leading-6 text-muted">
              {t("methodologyUnavailable")}
            </p>
          </div>
        )}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-lg font-semibold">{t("aboutGlossary")}</h2>
        <dl className="grid gap-4 sm:grid-cols-3">
          <Term label="Break-Rate" description={t("tooltipBreakRate")} />
          <Term
            label="Counterfactual"
            description={t("tooltipCounterfactual")}
          />
          <Term label="False Premise" description={t("tooltipFalsePremise")} />
        </dl>
      </Card>

      <Link
        href="/"
        className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-brand transition hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        ← {t("aboutBack")}
      </Link>
    </div>
  );
}

function Term({ label, description }: { label: string; description: string }) {
  return (
    <div className="rounded-xl bg-canvas/60 p-4">
      <dt className="flex items-center text-sm font-semibold text-ink">
        {label}
        <InfoTooltip label={label} description={description} />
      </dt>
      <dd className="mt-2 text-xs leading-5 text-muted">{description}</dd>
    </div>
  );
}
