import { useState } from "react";
import type { Me } from "../lib/me";
import styles from "./CompanyLogo.module.css";

export type Logo = NonNullable<Me["company"]["logo"]>;

/**
 * The company's logo on a white plate, so one made for a white page also
 * reads on the header's green. Draws nothing if the image doesn't load (a
 * phone without signal that never showed it before).
 */
export function CompanyLogo({ logo }: { logo: Logo }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (failedUrl === logo.url) return null;
  return (
    <span className={styles.plate}>
      <img
        className={styles.image}
        src={logo.url}
        // With the CSS height, they keep the header from moving when the image arrives.
        width={logo.width}
        height={logo.height}
        // The company's name is always written next to it.
        alt=""
        onError={() => setFailedUrl(logo.url)}
      />
    </span>
  );
}
