require("../config/database");
const { google, verifyMail, sendResetLink } = require("../config/authProviders");

async function checkAuth() {
  if (google) {
    const url = new URL(google.generateAuthUrl({ scope: ["openid", "email", "profile"] }));
    console.log("Google client configured. Confirm this redirect URI in Google Cloud and test login in the browser.");
    console.log(url.searchParams.get("redirect_uri"));
  } else {
    console.log("Google login needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and a valid callback URL.");
    process.exitCode = 1;
  }
  if (!verifyMail) {
    console.log("Password reset emails need SMTP_HOST, SMTP_USER and SMTP_PASS. Set SMTP_FROM for other providers than Gmail.");
    process.exitCode = 1;
    return;
  }
  if (!sendResetLink) {
    console.log("Set APP_URL to the HTTPS address of your Stayo site for password reset links.");
    process.exitCode = 1;
    return;
  }
  await verifyMail();
  console.log("SMTP login succeeded. No email was sent.");
}

checkAuth().catch(error => {
  console.error(error.code === "EAUTH"
    ? "SMTP login failed. Check the sender address and App Password."
    : "Could not verify the provider connection. Check the host, port and TLS settings.");
  process.exitCode = 1;
});
