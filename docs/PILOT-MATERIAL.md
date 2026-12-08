# QueuePulse — পাইলট উপকরণ (রিসেপশনিস্ট দ্রুত নির্দেশিকা ও স্লিপ লেআউট)

**Target Users:** বাংলাদেশের ডাক্তারের চেম্বার ও ছোট ক্লিনিকের রিসেপশনিস্ট ও রোগী  
**Version:** Pilot Readiness v1.1 (P0 + P1)

---

## ১. রিসেপশনিস্ট দ্রুত নির্দেশিকা (১ পৃষ্ঠা — বাংলা)

### শুরু করার আগে (প্রতিদিন একবার)
১. কম্পিউটার বা ট্যাবলেটে **QueuePulse** ওয়েবসাইট খুলুন এবং আপনার ইমেইল ও পাসওয়ার্ড দিয়ে **Sign In** করুন।  
২. **Dashboard** থেকে **Start Queue** বাটনে ক্লিক করুন, সেশনের নাম লিখুন (যেমন: *সন্ধ্যার চেম্বার*) এবং নিশ্চিত করুন।  
*(নোট: এক চেম্বারে একবারে কেবল একটিই সক্রিয় সিরিয়াল সেশন খোলা রাখা যায়।)*

---

### রোগীকে টোকেন ও কিউআর (QR) স্লিপ দেওয়া
১. লাইভ কিউ স্ক্রিনে **Issue Token** বাটনে ক্লিক করুন।  
২. চাইলে সংক্ষিপ্ত নোট দিন (যেমন: *রুম ২* বা *বয়স্ক*)।  
   - **সতর্কতা (গোপনীয়তা):** কখনোই রোগীর নাম, ফোন নম্বর বা রোগের বিবরণ লিখবেন না।  
৩. **Create Token** চাপলে স্লিপ পপ-আপ আসবে।  
৪. প্রিন্টার অনুযায়ী **58 mm Thermal** অথবা **A6 Sheet** নির্বাচন করে **Print Slip** চাপুন এবং স্লিপটি রোগীর হাতে দিন।  
   - প্রিন্টার না থাকলে রোগীকে স্ক্রিন থেকেই QR কোড স্ক্যান করতে বলুন অথবা **Copy Link** দিয়ে লিংক দেখান।  
   - রোগীর কোনো অ্যাপ ডাউনলোড বা অ্যাকাউন্ট খোলার প্রয়োজন নেই।

---

### সিরিয়াল চালানো (প্রতিটি রোগীর জন্য)
- **পরের রোগী ডাকা (`NEXT`):** বড় সবুজ **NEXT** বাটনে একবার ক্লিক করুন। এতে বর্তমান রোগী সম্পন্ন (`completed`) হবে এবং অপেক্ষমাণ তালিকার পরবর্তী রোগী **Now Serving**-এ চলে যাবে।  
  *(ডাবল-ক্লিক ভয় নেই—অ্যাপ নিজেই একই ক্লিক দুবার হওয়া আটকায়।)*
- **রোগী অনুপস্থিত থাকলে (`Skip`):** **Skip** বাটনে ক্লিক করে কনফার্মেশন ডায়ালগে নিশ্চিত করুন। রোগী *Skipped* তালিকায় চলে যাবে।
- **বাদ পড়া রোগী পরে এলে (`Recall`):** *Skipped* তালিকা থেকে সেই টোকেনের **Recall** বাটনে ক্লিক করে নিশ্চিত করুন। রোগী সিরিয়ালের শেষ প্রান্তে আবার যুক্ত হবে (টোকেন নম্বর একই থাকবে)।
- **ভুল করে Next বা Skip চাপলে (`Undo`):** **৩০ সেকেন্ডের মধ্যে** **Undo** বাটনে ক্লিক করে নিশ্চিত করলে আগের অবস্থায় ফিরে যাওয়া যাবে। ৩০ সেকেন্ড পার হয়ে গেলে Undo কাজ করবে না।
- **অপেক্ষমাণ রোগী চলে গেলে (`Cancel`):** অপেক্ষমাণ তালিকা থেকে **Cancel** চাপুন ও নিশ্চিত করুন।

---

### বিরতি ও সেশন বন্ধ করা
- **বিরতি (`Pause` / `Resume`):** ডাক্তার নামাজ, চা বা জরুরি কারণে সাময়িক বিরতি নিলে **Pause Queue** চাপুন। রোগীদের মোবাইলে সাথে সাথেই **"সিরিয়াল সাময়িকভাবে বিরতিতে"** বার্তা দেখা যাবে। ফিরে এলে **Resume** চাপুন।
- **চেম্বার শেষে (`Close Session`):** সব রোগী দেখা শেষ হলে **Close Session** চাপুন ও নিশ্চিত করুন। বন্ধ করার ১২ ঘণ্টা পর রোগীর QR লিংক স্বয়ংক্রিয়ভাবে মেয়াদোত্তীর্ণ হয়ে যাবে।

---

### নতুন রিসেপশনিস্ট যুক্ত করা (শুধু চেম্বার মালিক / Owner-এর জন্য)
১. নতুন রিসেপশনিস্ট আগে নিজের ইমেইল দিয়ে **Sign Up** করে **Settings** পেজ থেকে নিজের **Staff User ID (UUID)** কপি করে মালিককে দেবেন।  
২. মালিক **Settings -> Team Access** সেকশনে গিয়ে সেই UUID পেস্ট করে **Receptionist** নির্বাচন করে **Add Member** চাপবেন এবং কনফার্ম করবেন।

---

### সমস্যা হলে দ্রুত সমাধান
- **ইন্টারনেট চলে গেলে:** উপরের ব্যানারে *Offline / Reconnecting* দেখাবে। ইন্টারনেট ফিরলেই স্ক্রিন স্বয়ংক্রিয়ভাবে সঠিক সিরিয়ালে আপডেট হবে—পেজ রিলোড করলেও ডেটা হারাবে না।
- **"Another operator updated the queue" দেখালে:** অন্য কোনো ডিভাইস থেকে সিরিয়াল পরিবর্তন হয়েছে; পেজটি রিফ্রেশ করে নতুন অবস্থান দেখে আবার কাজ করুন।
- **রোগীর মোবাইলে আপডেট ধীরে হলে:** রোগীকে বলুন পেজটি খোলা রাখতে; ইন্টারনেট দুর্বল হলেও প্রতি ১০–১৫ সেকেন্ডে স্বয়ংক্রিয়ভাবে আপডেট হয়।

---

## ২. Printable QR Token Slip Layout Specification (`components/queue/TokenQrSlip.tsx`)

QueuePulse generates clean vector SVG QR slips (`qrcode.react`, error-correction level `M`) directly in the browser with two built-in print formats selectable from the `TokenIssuedSheet` dialog (`S8`).

### Format A — `58 mm` Thermal POS Receipt (Default — Standard Bangladesh Clinic Printer)
- **Paper Width:** `58 mm` roll (`max-w-[260px]` printable area, centered single-column layout).
- **Printer Settings:** Scale `100%`, Margins `None` / `Minimum`, Headers & Footers `Off`.
- **Visual Layout (Top to Bottom):**
  ```text
  --------------------------------
        DR. KARIM'S CHAMBER
          Evening Chamber
  --------------------------------
           SERIAL TOKEN
               #14
          [Optional Note]

          +--------------+
          |  [128x128]   |
          |   SVG QR     |
          +--------------+
  --------------------------------
  Scan QR or open link for live
  wait estimate (no app needed)
  /q/aaaa0000...00000014
  https://<domain>/q/aaaa...0014
  --------------------------------
  ```
- **Data Safety Check:** Prints **only** organization name, session name, serial number, optional non-PII desk note, and the opaque 32-hex `/q/[code]` link. Never prints internal UUIDs, phone numbers, or medical data.

### Format B — `A6` Sheet (`105 mm × 148 mm`, Standard Office / Inkjet Backup)
- **Layout:** Two-column header (left: Organization, Session, large monospace `#token_number`, optional note; right: `140×140 px` SVG QR code) + bottom full-width short path & URL footer.
- **Use Case:** Chambers without a `58 mm` thermal printer can cut A4 paper into four A6 slips or show the slip on screen for direct phone scanning.

### Patient Desk Tent Card Copy (Optional Counter Standee — Bangla + English)
> **লাইভ সিরিয়াল দেখুন — কোনো অ্যাপ লাগবে না!**  
> ১. আপনার স্লিপের **QR কোড** ফোনের ক্যামেরা দিয়ে স্ক্যান করুন।  
> ২. ঘরে বা বাইরে বসেই দেখুন এখন কোন সিরিয়াল চলছে ও আনুমানিক কতক্ষণ লাগবে।  
> *Scan your slip QR code — no app, no login. See Now Serving, people ahead, and estimated wait time live.*
