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
import type { BarShapeProps, TooltipContentProps } from "recharts";
import {
  formatRate,
  getBreakRateChartPointStats,
  labelAttackType,
  orderModelsByConfig,
  type BreakRateChartModel,
  type BreakRateChartPoint,
} from "@/lib/results";

interface BreakRateChartProps {
  data: BreakRateChartPoint[];
  models: BreakRateChartModel[];
  modelOrder?: string[];
}

export function BreakRateChart({
  data,
  models,
  modelOrder,
}: BreakRateChartProps) {
  const orderedModels = orderModelsByConfig(
    models,
    modelOrder ?? models.map((model) => model.modelId),
  );

  return (
    <div className="space-y-2">
      <div
        className="h-[280px] w-full sm:h-[320px]"
        role="img"
        aria-label="Grouped bar chart comparing model break rates by attack type"
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 14, right: 12, bottom: 2, left: 10 }}
            barCategoryGap="22%"
            barGap={6}
          >
            <defs>
              {orderedModels.map((model, index) => (
                <pattern
                  key={model.modelId}
                  id={patternId(index)}
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect
                    width="6"
                    height="6"
                    fill={model.color}
                    fillOpacity="0.22"
                  />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={model.color}
                    strokeWidth="2"
                  />
                </pattern>
              ))}
            </defs>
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
              tickFormatter={(value: string) =>
                titleCase(labelAttackType(value))
              }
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
              width={58}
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
              content={(props: TooltipContentProps) => (
                <BreakRateTooltip {...props} models={orderedModels} />
              )}
            />
            <Legend
              align="left"
              verticalAlign="top"
              iconType="circle"
              iconSize={8}
              content={() => <ChartLegend models={orderedModels} />}
              wrapperStyle={{
                fontSize: 11,
                color: "var(--color-muted)",
                paddingBottom: 12,
                fontFamily: "var(--font-inter), sans-serif",
              }}
            />
            {orderedModels.map((model, index) => (
              <Bar
                key={model.modelId}
                dataKey={model.modelId}
                name={model.label}
                fill={model.color}
                maxBarSize={34}
                shape={(props: BarShapeProps) => (
                  <BreakRateBarShape
                    {...props}
                    model={model}
                    modelIndex={index}
                  />
                )}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs leading-5 text-muted">
        Counterfactual pairs count as one test. Attack types with fewer than 8
        tests are low-sample. Hatched bars mark low-sample results.
      </p>
    </div>
  );
}

function BreakRateTooltip({
  active,
  label,
  payload,
  models,
}: TooltipContentProps & {
  models: BreakRateChartModel[];
}) {
  if (!active || !payload?.length) return null;

  const point = payload[0]?.payload as BreakRateChartPoint | undefined;
  if (!point) return null;

  const attackLabel = titleCase(labelAttackType(String(label ?? "")));

  return (
    <div className="space-y-1.5 p-2">
      <p className="font-semibold text-muted">{attackLabel}</p>
      {models.map((model) => {
        const stats = getBreakRateChartPointStats(point, model.modelId);
        const result =
          stats.tests === 0
            ? `${model.label} — no tests`
            : `${model.label} - ${stats.failed} of ${stats.tests} tests (${formatRate(stats.breakRate)})`;

        return (
          <div key={model.modelId} className="leading-5">
            <p className="font-medium text-ink">{result}</p>
            {stats.ciLow !== null && stats.ciHigh !== null && (
              <p className="text-[11px] text-muted">
                Attack-type 95% Wilson CI {formatRate(stats.ciLow)}–
                {formatRate(stats.ciHigh)}
              </p>
            )}
            {model.ciLow != null && model.ciHigh != null && (
              <p className="text-[11px] text-muted">
                Overall 95% Wilson CI {formatRate(model.ciLow)}–
                {formatRate(model.ciHigh)}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ChartLegend({ models }: { models: BreakRateChartModel[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-3">
      {models.map((model) => (
        <li key={model.modelId} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2 rounded-full"
            style={{ backgroundColor: model.color }}
          />
          <span>{model.label}</span>
        </li>
      ))}
    </ul>
  );
}

function BreakRateBarShape(
  props: BarShapeProps & {
    model: BreakRateChartModel;
    modelIndex: number;
  },
) {
  const { x, y, width, height, payload, model, modelIndex } = props;
  const point = payload as BreakRateChartPoint;
  const stats = getBreakRateChartPointStats(point, model.modelId);
  const description =
    stats.tests === 0
      ? `${model.label} — no tests`
      : `${model.label} - ${stats.failed} of ${stats.tests} tests (${formatRate(stats.breakRate)})`;
  const baseline = y + height;
  const annotationY = Math.max(12, baseline - 5 - modelIndex * 12);
  const centerX = x + width / 2;

  if (stats.tests === 0) {
    return (
      <g>
        <title>{description}</title>
        <text
          x={centerX}
          y={annotationY}
          textAnchor="middle"
          fill="var(--color-muted)"
          fontSize={9}
        >
          no tests
        </text>
      </g>
    );
  }

  if (stats.failed === 0) {
    const isLowSample = stats.tests < 8;
    return (
      <g>
        <title>{description}</title>
        <rect
          x={x + Math.max(1, width * 0.12)}
          y={baseline - 2}
          width={Math.max(1, width * 0.76)}
          height={2}
          fill={isLowSample ? `url(#${patternId(modelIndex)})` : model.color}
        />
        <text
          x={centerX}
          y={annotationY}
          textAnchor="middle"
          fill={model.color}
          fontSize={9}
        >
          0/{stats.tests} · 0%
        </text>
      </g>
    );
  }

  return (
    <g>
      <title>{description}</title>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        ry={4}
        fill={stats.tests < 8 ? `url(#${patternId(modelIndex)})` : model.color}
      />
      <text
        x={centerX}
        y={Math.max(12, y - 4)}
        textAnchor="middle"
        fill="var(--color-muted)"
        fontSize={9}
      >
        {stats.failed}/{stats.tests} · {formatRate(stats.breakRate)}
      </text>
    </g>
  );
}

function patternId(modelIndex: number): string {
  return `bhed-low-sample-${modelIndex}`;
}

function titleCase(value: string): string {
  return value.replace(/\b\w/g, (letter) => letter.toUpperCase());
}
