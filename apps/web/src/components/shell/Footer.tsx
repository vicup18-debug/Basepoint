import Link from "next/link";
import { Clock, MapPin } from "lucide-react";
import { Logo } from "../Logo";
import styles from "./Shell.module.css";

/**
 * Footer from the design. Bracketed values ([address], [phone number]) are
 * placeholders in the Figma file too; fill them in once Sidi and Sons confirms.
 */
export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerColumns}>
        <div className={`${styles.footerColumn} ${styles.footerStore}`}>
          <Logo className={styles.footerLogo} />
          <p className={styles.footerTagline}>Everything you need. Under one roof.</p>
          <p className={styles.footerFact}>
            <MapPin aria-hidden strokeWidth={2} />
            Head office: [address], Kaduna
          </p>
          <p className={styles.footerFact}>
            <Clock aria-hidden strokeWidth={2} />
            Branches across Kaduna and Abuja
          </p>
          <Link prefetch={false} href="/stores" className={styles.footerFact}>
            <Clock aria-hidden strokeWidth={2} />
            Find a store near you
          </Link>
        </div>
        <nav className={styles.footerColumn} aria-labelledby="footer-help">
          <p id="footer-help" className={styles.footerHeading}>
            Help
          </p>
          <Link prefetch={false} href="/help/delivery">
            Delivery and pickup
          </Link>
          <Link prefetch={false} href="/help/returns">
            Returns and refunds
          </Link>
          <Link prefetch={false} href="/orders">
            Track an order
          </Link>
          <Link prefetch={false} href="/help">
            FAQs
          </Link>
        </nav>
        <div className={styles.footerColumn}>
          <p className={styles.footerHeading}>Contact us</p>
          <p>Call [phone number]</p>
          <p>WhatsApp [number]</p>
          <p>[email address]</p>
        </div>
        <div className={styles.footerColumn}>
          <p className={styles.footerHeading}>Pay with</p>
          <p>Card</p>
          <p>Bank transfer</p>
          <p>Mobile money</p>
        </div>
      </div>
      <div className={styles.footerDivider} />
      <div className={styles.footerBottom}>
        <p>© {new Date().getFullYear()} Sidi and Sons Supermarket</p>
        <nav className={styles.footerLegal} aria-label="Legal">
          <Link prefetch={false} href="/terms">
            Terms
          </Link>
          <Link prefetch={false} href="/privacy">
            Privacy
          </Link>
          <Link prefetch={false} href="/refund-policy">
            Refund policy
          </Link>
        </nav>
      </div>
    </footer>
  );
}
