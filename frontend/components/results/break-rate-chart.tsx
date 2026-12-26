"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { labelAttackType } from "@/lib/results";
import type { BreakRateChartModel, BreakRateChartPoint } from "@/lib/results";

interface BreakRateChartProps {
  data: BreakRateChartPoint[];
  models: BreakRateChartModel[];
}

export function BreakRateChart({ data, models }: BreakRateChartProps) {
  return (
    <div
      className="h-[280px] w-full sm:h-[320px]"
      role="img"
      aria-label="Grouped bar chart comparing model break rates by attack type"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 12, right: 10, bottom: 2, left: -14 }}
          barCategoryGap="22%"
          barGap={6}
        >
          <CartesianGrid
            stroke="var(--color-line)"
            strokeOpacity={0.7}
            strokeDasharray="3 5"
            vertical={false}
          />
          <XAxis
            dataKey="attackType"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--color-muted)", fontSize: 11 }}
            tickFormatter={(value: string) => titleCase(labelAttackType(value))}
            interval={0}
            minTickGap={4}
            angle={-12}
            textAnchor="end"
            height={54}
            tickMargin={8}
          />
          <YAxis
            domain={[0, 100]}
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--color-muted)", fontSize: 11 }}
            tickFormatter={(value: number) => `${value}%`}
            width={46}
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
            itemStyle={{ color: "var(--color-ink)" }}
            labelStyle={{ color: "var(--color-muted)", fontWeight: 600 }}
            formatter={(value) => `${Number(value).toFixed(1)}%`}
            labelFormatter={(value) =>
              titleCase(labelAttackType(String(value)))
            }
          />
          <Legend
            align="left"
            verticalAlign="top"
            iconType="circle"
            iconSize={8}
            wrapperStyle={{
              fontSize: 11,
              color: "var(--color-muted)",
              paddingBottom: 12,
              fontFamily: "var(--font-inter), sans-serif",
            }}
          />
          {models.map((model) => (
            <Bar
              key={model.modelId}
              dataKey={model.modelId}
              name={model.label}
              fill={model.color}
              radius={[5, 5, 0, 0]}
              maxBarSize={34}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function titleCase(value: string): string {
  return value.replace(/\b\w/g, (letter) => letter.toUpperCase());
}
