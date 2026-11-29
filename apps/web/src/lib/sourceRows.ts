/** A PostgreSQL column type as the DuckDB type it's stored as. */
export const toDuckType = (t: string): string => {
  const s = t.toLowerCase();
  if (/^jsonb?$/.test(s)) return "JSON";
  if (/^(smallint|int2|tinyint|mediumint|integer|int4|int|serial)/.test(s)) return "INTEGER";
  if (/^(bigint|int8|bigserial)/.test(s)) return "BIGINT";
  if (/^(numeric|decimal|double|real|float|money)/.test(s)) return "DOUBLE";
  if (/^bool|^bit\(1\)/.test(s)) return "BOOLEAN";
  if (/^date$/.test(s)) return "DATE";
  if (/^(timestamp|datetime)/.test(s)) return "TIMESTAMP";
  return /^(integer|bigint|double|boolean|date|timestamp|varchar|hugeint|decimal|float)/.test(s) ? t.toUpperCase() : "VARCHAR";
};
