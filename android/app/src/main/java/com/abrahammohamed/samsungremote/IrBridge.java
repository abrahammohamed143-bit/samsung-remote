package com.abrahammohamed.samsungremote;

import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.ConsumerIrManager;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * جسر الإرسال والتخزين: بيوصّل واجهة الـ WebView بباعث الأشعة تحت الحمرا
 * وبمخزنين ثابتين في أندرويد: ملف JSON في مجلد التطبيق الداخلي، ونسخة سريعة
 * في SharedPreferences. اختيار الشاشة بيتكتب في الاتنين، وبيتقرأ من الملف
 * الأول عند فتح التطبيق، فبيفضل محفوظ حتى لو اتمسح تخزين المتصفح أو
 * SharedPreferences (تنظيف بيانات، تحديث، أو قتل التطبيق).
 *
 * الإرسال بيتم بـ ConsumerIrManager.transmit على تردد ٣٨ كيلوهرتز، والنبضات
 * بتيجي من الجافاسكريبت كقائمة ميكروثانية (توقيت NEC)، في ثريد لوحده.
 */
public class IrBridge {

    private static final String PREFS = "ir_remote_store";

    private final Context ctx;
    private final ConsumerIrManager ir;
    private final Vibrator vib;
    private final SharedPreferences prefs;
    private final ExecutorService queue = Executors.newSingleThreadExecutor();

    IrBridge(Context context) {
        this.ctx = context.getApplicationContext();
        this.ir = (ConsumerIrManager) ctx.getSystemService(Context.CONSUMER_IR_SERVICE);
        this.vib = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
        this.prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** معلومات الجهاز: هل فيه باعث، والترددات المدعومة، وإصدار الأندرويد. */
    @JavascriptInterface
    public String status() {
        JSONObject o = new JSONObject();
        try {
            boolean has = ir != null && ir.hasIrEmitter();
            o.put("has", has);
            o.put("api", Build.VERSION.SDK_INT);
            o.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            o.put("app", "android");
            JSONArray freqs = new JSONArray();
            if (has) {
                ConsumerIrManager.CarrierFrequencyRange[] ranges = ir.getCarrierFrequencies();
                if (ranges != null) {
                    for (ConsumerIrManager.CarrierFrequencyRange r : ranges) {
                        freqs.put(r.getMinFrequency() + "-" + r.getMaxFrequency());
                    }
                }
            }
            o.put("freqs", freqs);
        } catch (Exception e) {
            try {
                o.put("has", false);
                o.put("app", "android");
                o.put("error", String.valueOf(e.getMessage()));
            } catch (Exception ignored) {
            }
        }
        return o.toString();
    }

    /* ---------------- التخزين: ملف في مجلد التطبيق ---------------- */

    private File fileFor(String name) {
        String safe = String.valueOf(name).replaceAll("[^A-Za-z0-9._-]", "_");
        return new File(ctx.getFilesDir(), "store_" + safe + ".json");
    }

    @JavascriptInterface
    public String fileGet(String name) {
        FileInputStream in = null;
        try {
            File f = fileFor(name);
            if (!f.exists() || f.length() == 0) {
                return null;
            }
            byte[] buf = new byte[(int) f.length()];
            in = new FileInputStream(f);
            int read = 0;
            while (read < buf.length) {
                int n = in.read(buf, read, buf.length - read);
                if (n <= 0) break;
                read += n;
            }
            return new String(buf, 0, read, "UTF-8");
        } catch (Exception e) {
            return null;
        } finally {
            try { if (in != null) in.close(); } catch (Exception ignored) {}
        }
    }

    @JavascriptInterface
    public boolean fileSet(String name, String value) {
        FileOutputStream out = null;
        try {
            File f = fileFor(name);
            File tmp = new File(f.getAbsolutePath() + ".tmp");
            out = new FileOutputStream(tmp);
            out.write(value.getBytes("UTF-8"));
            out.flush();
            try { out.getFD().sync(); } catch (Exception ignored) {}
            out.close();
            out = null;
            if (tmp.renameTo(f)) {
                return true;
            }
            // لو الـrename فشل (ملف موجود) نمسح ونحاول تاني
            if (f.exists() && f.delete()) {
                return tmp.renameTo(f);
            }
            return false;
        } catch (Exception e) {
            return false;
        } finally {
            try { if (out != null) out.close(); } catch (Exception ignored) {}
        }
    }

    @JavascriptInterface
    public boolean fileDel(String name) {
        try {
            File f = fileFor(name);
            return !f.exists() || f.delete();
        } catch (Exception e) {
            return false;
        }
    }

    /* ---------------- التخزين: SharedPreferences (نسخة سريعة) ---------------- */

    @JavascriptInterface
    public String storeGet(String key) {
        try {
            return prefs.getString(key, null);
        } catch (Exception e) {
            return null;
        }
    }

    @JavascriptInterface
    public boolean storeSet(String key, String value) {
        try {
            SharedPreferences.Editor ed = prefs.edit();
            if (value == null) {
                ed.remove(key);
            } else {
                ed.putString(key, value);
            }
            return ed.commit();
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean storeDel(String key) {
        try {
            return prefs.edit().remove(key).commit();
        } catch (Exception e) {
            return false;
        }
    }

    /* ---------------- الإرسال ---------------- */

    /** إرسال نمط نبضات: نص فيه أرقام ميكروثانية مفصولة بفاصلة، وتردد بالهرتز. */
    @JavascriptInterface
    public boolean transmit(final String patternCsv, final int frequency) {
        if (ir == null || !ir.hasIrEmitter() || patternCsv == null || patternCsv.isEmpty()) {
            return false;
        }
        final int freq = frequency > 0 ? frequency : 38000;
        final int[] pattern;
        try {
            String[] parts = patternCsv.split(",");
            pattern = new int[parts.length];
            for (int i = 0; i < parts.length; i++) {
                pattern[i] = (int) Double.parseDouble(parts[i].trim());
            }
        } catch (Exception e) {
            return false;
        }
        if (pattern.length < 2) {
            return false;
        }
        queue.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    ir.transmit(freq, pattern);
                } catch (Exception ignored) {
                }
            }
        });
        return true;
    }

    /** اهتزاز قصير عند الضغط على أي زر. */
    @JavascriptInterface
    public void vibrate(int ms) {
        if (vib == null || !vib.hasVibrator()) {
            return;
        }
        int d = ms > 0 ? Math.min(ms, 60) : 14;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vib.vibrate(VibrationEffect.createOneShot(d, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vib.vibrate(d);
            }
        } catch (Exception ignored) {
        }
    }
}
