"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface PatchBreakRateChartProps {
  patchId: string;
  beforeRate: number;
  afterRate: number;
}

export function PatchBreakRateChart({
  patchId,
  beforeRate,
  afterRate,
}: PatchBreakRateChartProps) {
  const improved = afterRate <= beforeRate;
  const chartMax = Math.max(
    10,
    Math.ceil(Math.max(beforeRate, afterRate) / 10) * 10 + 5,
  );
  const data = [
    { stage: "Before", breakRate: beforeRate },
    { stage: "After", breakRate: afterRate },
  ];

  return (
    <div
      key={patchId}
      className="h-[280px] w-full min-w-0"
      role="img"
      aria-label={`Break-rate changed from ${beforeRate.toFixed(1)} percent before patch to ${afterRate.toFixed(1)} percent after patch`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 24, right: 18, bottom: 8, left: -14 }}
          barCategoryGap="42%"
        >
          <CartesianGrid
            stroke="var(--color-line)"
            strokeOpacity={0.7}
            strokeDasharray="3 5"
            vertical={false}
          />
          <XAxis
            dataKey="stage"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--color-muted)", fontSize: 12 }}
          />
          <YAxis
            domain={[0, chartMax]}
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--color-muted)", fontSize: 11 }}
            tickFormatter={(value: number) => `${value}%`}
            width={48}
          />
          <Tooltip
            cursor={{ fill: "var(--color-line)", fillOpacity: 0.28 }}
            contentStyle={{
              background: "var(--color-surface)",
              border: "1px solid var(--color-line)",
              borderRadius: 12,
              color: "var(--color-ink)",
              fontSize: 12,
              fontFamily: "var(--font-inter), sans-serif",
            }}
            labelStyle={{ color: "var(--color-muted)", fontWeight: 600 }}
            formatter={(value) => [
              `${Number(value).toFixed(1)}%`,
              "Break-rate",
            ]}
          />
          <Bar
            dataKey="breakRate"
            name="Break-rate"
            radius={[7, 7, 0, 0]}
            maxBarSize={88}
            isAnimationActive
            animationDuration={1_200}
            animationEasing="ease-out"
          >
            <LabelList
              dataKey="breakRate"
              position="top"
              formatter={(value) => `${Number(value).toFixed(1)}%`}
              fill="var(--color-ink)"
              fontSize={12}
              fontWeight={700}
            />
            {data.map((point) => (
              <Cell
                key={`${patchId}-${point.stage}`}
                fill={
                  point.stage === "Before"
                    ? "var(--color-brand)"
                    : improved
                      ? "var(--color-verified)"
                      : "var(--color-failure)"
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
