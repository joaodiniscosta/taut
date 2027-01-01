import { short } from "../lib/payees";

/** A transaction, short, with a link where there is an explorer. */
export const Hash = ({ value, explorer }) => {
  if (!value) return <span className="dim">Never sent</span>;
  const code = <code title={value}>{short(value)}</code>;
  return explorer ? (
    <a href={`${explorer}${value}`} target="_blank" rel="noreferrer">
      {code}
    </a>
  ) : (
    code
  );
};
