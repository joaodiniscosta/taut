/** A transaction, short, with a link where there is an explorer. */
export const Hash = ({ value, explorer }) => {
  if (!value) return <span className="dim">Never sent</span>;
  const short = (
    <code title={value}>
      {value.slice(0, 8)}…{value.slice(-4)}
    </code>
  );
  return explorer ? (
    <a href={`${explorer}${value}`} target="_blank" rel="noreferrer">
      {short}
    </a>
  ) : (
    short
  );
};
