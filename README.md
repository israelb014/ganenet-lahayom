# גננת להיום

לוח זמינות ציבורי וחינמי, בעברית. גננות, סייעות ומטפלות מפרסמות באילו ימים הן פנויות; גנים והורים מחפשים מי פנויה ביום מסוים ופונים אליה בוואטסאפ או בטלפון. בלי תשלומים, בלי פרסומות, בלי מעקב.

מצב הפרויקט, החלטות ומה נשאר: [STATUS.md](STATUS.md).

## מבנה
| תיקייה | תוכן |
|---|---|
| `src/` | ה-Worker של Cloudflare: מגיש את האתר, ה-API, והמשימה המתוזמנת |
| `public/` | האתר: עמוד הבית וההורדות, המסמכים המשפטיים, והאפליקציה (`public/app/`, JavaScript בלי פריימוורק ובלי שלב בנייה) |
| `public/app/logic.js` | הלוגיקה המשותפת לשרת וללקוח: תאריכים לפי שעון ישראל וכללי ההתאמה של החיפוש |
| `migrations/` | סכמת מסד הנתונים (D1) |
| `android/` | מעטפת Capacitor (`com.ibfix.ganenet`) שטוענת את האתר החי |
| `desktop/` | מעטפת Electron (Windows, deb, AppImage) עם עדכון אוטומטי |
| `config/site.json` | כתובת האתר החי – מקור אחד לכל המעטפות |
| `scripts/` | יצירת חשבון המנהל, הגדרות המעטפות, רינדור אייקונים |
| `tests/` | בדיקות יחידה, בדיקות API, בדיקות דפדפן, ובדיקת אבטחה מול האתר החי |
| `ibfix/` | ההפניה הקצרה ib-fix.com/ganenet |

## פיתוח
```bash
npm ci
npm run test:setup     # מסד נתונים מקומי + מנהל מקומי
npm run dev:test       # http://localhost:8787 (בלי הגבלות קצב, לבדיקות)
npm run test:unit      # כללי ההתאמה, תאריכים, מעטפות
npm run test:api       # מול השרת המקומי
npm run test:e2e       # דפדפן, 390x844 ו-1440x900 (Node 20 ומעלה)
```

## פרסום
- **האתר וה-API:** `npm run deploy:live` ממחשב מחובר ל-Cloudflare, או אוטומטית בכל push ל-main אם הוגדר הסוד `CLOUDFLARE_API_TOKEN`.
- **האפליקציות:** `git tag vX.Y.Z && git push --tags` – GitHub Actions בונה APK חתום, exe, deb ו-AppImage ומצרף ל-Release. הגרסה ב-`package.json` חייבת להתאים לתג.
- האפליקציות טוענות את האתר החי, ולכן שינוי באתר מגיע לכולם מיד. גרסה חדשה של המעטפת נדרשת רק כשמשנים את המעטפת עצמה.

## סודות
שום סוד לא נמצא במאגר. ב-Cloudflare (`wrangler secret`): `PEPPER`, `NTFY_TOPIC`. ב-GitHub: מפתח החתימה לאנדרואיד (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).

## חשבון המנהל
נוצר רק בסקריפט צד-שרת: `PEPPER=... node scripts/create-admin.mjs --remote`. אין שום דרך להפוך למנהל דרך ה-API.

מפעיל השירות: ישראל בורוכוב · ib@ib-fix.com
