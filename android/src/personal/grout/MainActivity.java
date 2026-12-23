package personal.grout;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Display;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Shows the bundled game full screen and gives it saving and vibration. */
public class MainActivity extends Activity {
    private WebView web;
    private Phone phone;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        useFastestScreenMode();
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.wall));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);
        web.addJavascriptInterface(phone = new Phone(), "Phone");

        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(getColor(R.color.wall));
        frame.addView(web);
        // Keep the game clear of the status bar, camera cutout and gesture bar.
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            }
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(frame);
        web.loadUrl("file:///android_asset/index.html");
    }

    /** Many phones run apps at 60 frames a second unless one asks for more. Keeps the current resolution. */
    private void useFastestScreenMode() {
        Display display = getWindowManager().getDefaultDisplay();
        Display.Mode best = display.getMode();
        for (Display.Mode mode : display.getSupportedModes())
            if (mode.getPhysicalWidth() == best.getPhysicalWidth() && mode.getPhysicalHeight() == best.getPhysicalHeight() && mode.getRefreshRate() > best.getRefreshRate())
                best = mode;
        WindowManager.LayoutParams window = getWindow().getAttributes();
        window.preferredDisplayModeId = best.getModeId();
        window.preferredRefreshRate = best.getRefreshRate();
        getWindow().setAttributes(window);
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() { web.destroy(); phone.motor.shutdown(); super.onDestroy(); }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("goBack()", closed -> { if (!"true".equals(closed)) moveTaskToBack(true); });
    }

    private class Phone {
        private final SharedPreferences prefs = getSharedPreferences("grout", MODE_PRIVATE);
        private final Vibrator vibrator = getSystemService(Vibrator.class);
        private final boolean canBuzz = vibrator != null && vibrator.hasVibrator();
        // The game waits for these calls, so the motor is driven from a thread of its own
        private final ExecutorService motor = Executors.newSingleThreadExecutor();

        @JavascriptInterface public String load() { return prefs.getString("save", ""); }
        @JavascriptInterface public void save(String text) { prefs.edit().putString("save", text).apply(); }
        @JavascriptInterface public void buzz(int ms) {
            if (canBuzz && !motor.isShutdown())
                motor.execute(() -> vibrator.vibrate(VibrationEffect.createOneShot(Math.max(1, Math.min(ms, 200)), VibrationEffect.DEFAULT_AMPLITUDE)));
        }
    }
}
