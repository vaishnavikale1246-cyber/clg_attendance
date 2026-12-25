import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

export function AttendanceTrendChart({
  data,
}: {
  data: Array<{ label: string; percentage: number; present: number; absent: number }>;
}) {
  if (data.length === 0) {
    return (
      <div className="h-60 flex items-center justify-center text-sm text-slate-500">
        No attendance sessions recorded yet.
      </div>
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="attGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#5146E5" stopOpacity={0.28} />
              <stop offset="95%" stopColor="#5146E5" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: '#64748b' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fontSize: 11, fill: '#64748b' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `${v}%`}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#101A35',
              border: 'none',
              borderRadius: '10px',
              color: '#fff',
              fontSize: '12px',
            }}
            formatter={(val: unknown) => [`${val}%`, 'Attendance']}
          />
          <Area
            type="monotone"
            dataKey="percentage"
            stroke="#5146E5"
            strokeWidth={2.5}
            fill="url(#attGrad)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ClassComparisonChart({
  data,
}: {
  data: Array<{ shortCode: string; percentage: number; studentCount: number }>;
}) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="shortCode"
            tick={{ fontSize: 12, fill: '#64748b' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fontSize: 11, fill: '#64748b' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `${v}%`}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#101A35',
              border: 'none',
              borderRadius: '10px',
              color: '#fff',
              fontSize: '12px',
            }}
            formatter={(val: unknown) => [`${val}%`, 'Avg Attendance']}
          />
          <Bar dataKey="percentage" fill="#2563EB" radius={[8, 8, 0, 0]} maxBarSize={56} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AttendanceHeatmap({
  trends,
}: {
  trends: Array<{ date: string; percentage: number; total: number }>;
}) {
  if (trends.length === 0) return null;
  return (
    <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-11 gap-2">
      {trends.map((day) => {
        const bg =
          day.percentage >= 85
            ? 'bg-emerald-600 text-white'
            : day.percentage >= 75
            ? 'bg-emerald-500/80 text-white'
            : day.percentage >= 60
            ? 'bg-amber-500 text-white'
            : 'bg-rose-600 text-white';
        return (
          <div
            key={day.date}
            title={`${day.date}: ${day.percentage}% (${day.total} records)`}
            className={`rounded-lg p-2 text-center transition-transform hover:scale-105 ${bg}`}
          >
            <p className="font-mono text-[10px] opacity-90">{day.date.slice(5)}</p>
            <p className="font-mono text-xs font-semibold tabular-nums mt-0.5">
              {Math.round(day.percentage)}%
            </p>
          </div>
        );
      })}
    </div>
  );
}
