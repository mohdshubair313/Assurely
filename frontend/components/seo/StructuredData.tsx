interface StructuredDataProps {
  data: Record<string, unknown> | readonly Record<string, unknown>[];
  id?: string;
}

/**
 * Renders JSON-LD structured data safely in a Next.js App Router page or layout.
 * Escapes `<` to prevent accidental closing-script injection.
 */
export function StructuredData({ data, id }: StructuredDataProps) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return (
    <script
      id={id}
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}

export default StructuredData;
