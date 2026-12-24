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
      className="h-[300px] w-full"
      role="img"
      aria-label="Grouped bar chart comparing model break rates by attack type"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 12, right: 12, bottom: 0, left: -14 }}
          barCategoryGap="24%"
          barGap={8}
        >
          <CartesianGrid
            stroke="rgba(146, 161, 186, 0.16)"
            strokeDasharray="3 5"
            vertical={false}
          />
          <XAxis
            dataKey="attackType"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#92a1ba", fontSize: 11 }}
            tickFormatter={(value: string) => titleCase(labelAttackType(value))}
            interval={0}
          />
          <YAxis
            domain={[0, 100]}
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#92a1ba", fontSize: 11 }}
            tickFormatter={(value: number) => `${value}%`}
            width={46}
          />
          <Tooltip
            cursor={{ fill: "rgba(146, 161, 186, 0.08)" }}
            contentStyle={{
              background: "#10182b",
              border: "1px solid #26334d",
              borderRadius: 12,
              color: "#edf3ff",
              fontSize: 12,
            }}
            formatter={(value) => `${Number(value).toFixed(1)}%`}
            labelFormatter={(value) =>
              titleCase(labelAttackType(String(value)))
            }
          />
          <Legend
            align="right"
            verticalAlign="top"
            iconType="circle"
            iconSize={8}
            wrapperStyle={{ fontSize: 12, color: "#92a1ba", paddingBottom: 12 }}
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
