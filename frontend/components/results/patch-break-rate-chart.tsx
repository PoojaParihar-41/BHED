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
          margin={{ top: 24, right: 24, bottom: 8, left: -14 }}
          barCategoryGap="42%"
        >
          <CartesianGrid
            stroke="rgba(146, 161, 186, 0.16)"
            strokeDasharray="3 5"
            vertical={false}
          />
          <XAxis
            dataKey="stage"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#92a1ba", fontSize: 12 }}
          />
          <YAxis
            domain={[0, chartMax]}
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#92a1ba", fontSize: 11 }}
            tickFormatter={(value: number) => `${value}%`}
            width={48}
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
              fill="#edf3ff"
              fontSize={12}
              fontWeight={700}
            />
            {data.map((point) => (
              <Cell
                key={`${patchId}-${point.stage}`}
                fill={point.stage === "Before" ? "#0072B2" : "#D55E00"}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
