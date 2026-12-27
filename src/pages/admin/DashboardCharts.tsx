// Recharts lives here, behind React.lazy in Dashboard.tsx, so the chart
// library (~370 KB) is a separate vendor-charts chunk that only loads
// when the admin dashboard actually renders a chart — it is not part of
// the Dashboard page chunk and never precached for public visitors.
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  borderColor: "hsl(var(--border))",
  color: "hsl(var(--foreground))",
};

const money = (n: number) => `৳${n.toLocaleString("en-BD", { maximumFractionDigits: 2 })}`;

export const SalesChart = ({ daily }: { daily: { day: string; sales: number }[] }) => (
  <ResponsiveContainer width="100%" height="100%">
    <BarChart data={daily} margin={{ left: 0, right: 8 }}>
      <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
      <XAxis dataKey="day" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
      <YAxis width={48} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
      <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => money(Number(v))} />
      <Bar dataKey="sales" name="Sales" fill="hsl(var(--chart-3))" radius={[4, 4, 0, 0]} />
    </BarChart>
  </ResponsiveContainer>
);

export const StatusChart = ({
  statusData,
  cellColors,
}: {
  statusData: { name: string; value: number }[];
  cellColors: string[];
}) => (
  <ResponsiveContainer width="100%" height="100%">
    <PieChart>
      <Pie data={statusData} dataKey="value" innerRadius="55%" outerRadius="85%" label={false}>
        {statusData.map((s, i) => (
          <Cell key={s.name} fill={cellColors[i]} />
        ))}
      </Pie>
      <Tooltip contentStyle={tooltipStyle} />
    </PieChart>
  </ResponsiveContainer>
);
