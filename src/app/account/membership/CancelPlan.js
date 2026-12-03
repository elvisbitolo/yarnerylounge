"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "../account.module.css";

export default function CancelPlan({ planLabel }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [linked, setLinked] = useState(false);
  const [shopifyEmail, setShopifyEmail] = useState("");
  const [statusError, setStatusError] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const checkShopifyLink = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/shopify/status", {
        credentials: "include",
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "We could not check your Shopify connection.");
      }
      setLinked(Boolean(data.linked));
      setShopifyEmail(data.email || "");
      setStatusError("");
    } catch (err) {
      setStatusError(err.message || "We could not check your Shopify connection.");
      setLinked(false);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadShopifyStatus() {
      try {
        const response = await fetch("/api/auth/shopify/status", {
          credentials: "include",
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
          throw new Error(data.error || "We could not check your Shopify connection.");
        }
        if (active) {
          setLinked(Boolean(data.linked));
          setShopifyEmail(data.email || "");
          setStatusError("");
        }
      } catch (err) {
        if (active) {
          setStatusError(err.message || "We could not check your Shopify connection.");
          setLinked(false);
        }
      } finally {
        if (active) setChecking(false);
      }
    }

    loadShopifyStatus();
    return () => {
      active = false;
    };
  }, []);

  async function cancel() {
    if (busy || checking || !linked) return;
    const confirmed = window.confirm(
      `Are you sure you want to cancel your ${planLabel} membership? Your paid access and recurring billing will end immediately.`,
    );
    if (!confirmed) return;

    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/membership/cancel", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        if (["LINK_SHOPIFY", "RELINK_REQUIRED"].includes(data.code)) {
          setLinked(false);
          setError("Your Shopify connection needs attention. Please connect it again before cancelling.");
        } else {
          throw new Error(data.error || "Cancellation failed. Please try again.");
        }
        return;
      }
      setDone(true);
      router.refresh();
    } catch (err) {
      setError(err.message || "We could not cancel your membership. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className={styles.cancelSuccess} role="status">
        <strong>Your membership has been cancelled.</strong>
        <p>Your recurring Shopify billing has been stopped and your account is now on the free Flirting tier.</p>
      </div>
    );
  }

  return (
    <section className={styles.cancelPlan} aria-labelledby="cancel-membership-title">
      <div>
        <h3 className={styles.cancelTitle} id="cancel-membership-title">Cancel paid membership</h3>
        <p className={styles.cancelCopy}>
          To cancel safely, first connect the Shopify account you used when you subscribed.
          We will bring you back here automatically when the connection is complete.
        </p>
      </div>

      <div className={styles.cancelSteps}>
        <div className={styles.cancelStep}>
          <span className={styles.cancelStepNumber}>1</span>
          <div className={styles.cancelStepContent}>
            <strong>Connect your Shopify account</strong>
            <p>Use the same email address you used for your membership.</p>
            {checking ? (
              <p className={styles.cancelStatus}>Checking your Shopify connection…</p>
            ) : linked ? (
              <div className={styles.cancelConnected} role="status">
                <span aria-hidden="true">✓</span>
                <span>
                  Shopify is connected{shopifyEmail ? ` as ${shopifyEmail}` : ""}.
                </span>
              </div>
            ) : (
              <>
                {statusError ? <p className={styles.cancelError} role="alert">{statusError}</p> : null}
                <a className={styles.cancelConnectButton} href="/api/auth/shopify/link">
                  Connect Shopify account
                </a>
                <p className={styles.cancelSmallPrint}>
                  Shopify will open securely. Sign in and approve the connection. You will return to this page automatically.
                </p>
                <button
                  type="button"
                  className={styles.cancelRetryButton}
                  onClick={() => { setChecking(true); checkShopifyLink(); }}
                  disabled={checking}
                >
                  I have connected — check again
                </button>
              </>
            )}
          </div>
        </div>

        <div className={`${styles.cancelStep} ${!linked ? styles.cancelStepLocked : ""}`}>
          <span className={styles.cancelStepNumber}>2</span>
          <div className={styles.cancelStepContent}>
            <strong>Cancel your membership</strong>
            <p>
              {linked
                ? "Your Shopify account is connected. You can now cancel your paid membership."
                : "This step becomes available after Shopify confirms your account connection."}
            </p>
            <button
              type="button"
              className={styles.cancelButton}
              onClick={cancel}
              disabled={!linked || checking || busy}
              aria-disabled={!linked || checking || busy}
            >
              {busy ? "Cancelling membership…" : "Cancel membership"}
            </button>
          </div>
        </div>
      </div>

      {error ? <p className={styles.cancelError} role="alert">{error}</p> : null}
      <p className={styles.cancelNotice}>
        Cancellation takes effect immediately. Your paid features will end and your account will move to the free Flirting tier.
      </p>
    </section>
  );
}
