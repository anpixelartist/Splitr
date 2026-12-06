package bench.ocr;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.os.Bundle;
import android.widget.TextView;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.File;
import java.io.FileWriter;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONObject;

/** Reads every image in files/in with ML Kit and writes files/out/<name>.json, then files/out/DONE. */
public class Main extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        TextView tv = new TextView(this);
        tv.setText("Reading…");
        setContentView(tv);
        new Thread(() -> {
            StringBuilder log = new StringBuilder();
            try {
                File in = getExternalFilesDir("in"), out = getExternalFilesDir("out");
                TextRecognizer rec = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                File[] files = in.listFiles();
                Arrays.sort(files);
                for (File f : files) {
                    Bitmap bmp = BitmapFactory.decodeFile(f.getPath());
                    long t0 = System.currentTimeMillis();
                    Text text = Tasks.await(rec.process(InputImage.fromBitmap(bmp, 0)));
                    long ms = System.currentTimeMillis() - t0;
                    JSONObject o = new JSONObject();
                    o.put("ms", ms).put("width", bmp.getWidth()).put("height", bmp.getHeight()).put("text", text.getText());
                    JSONArray lines = new JSONArray();
                    for (Text.TextBlock bl : text.getTextBlocks()) for (Text.Line ln : bl.getLines()) {
                        JSONObject l = new JSONObject().put("text", ln.getText()).put("box", box(ln.getBoundingBox())).put("conf", ln.getConfidence());
                        JSONArray els = new JSONArray();
                        for (Text.Element e : ln.getElements()) {
                            JSONObject eo = new JSONObject().put("text", e.getText()).put("box", box(e.getBoundingBox())).put("conf", e.getConfidence());
                            JSONArray syms = new JSONArray();
                            for (Text.Symbol s : e.getSymbols()) syms.put(new JSONObject().put("text", s.getText()).put("box", box(s.getBoundingBox())).put("conf", s.getConfidence()));
                            eo.put("symbols", syms);
                            els.put(eo);
                        }
                        l.put("elements", els);
                        lines.put(l);
                    }
                    o.put("lines", lines);
                    try (FileWriter w = new FileWriter(new File(out, f.getName() + ".json"))) { w.write(o.toString(1)); }
                    log.append(f.getName()).append(" ").append(ms).append("ms\n");
                }
                try (FileWriter w = new FileWriter(new File(out, "DONE"))) { w.write(log.toString()); }
            } catch (Exception e) {
                log.append("ERROR ").append(e);
                try (FileWriter w = new FileWriter(new File(getExternalFilesDir("out"), "DONE"))) { w.write(log.toString()); } catch (Exception ignored) {}
            }
            runOnUiThread(() -> tv.setText(log));
        }).start();
    }

    private static JSONArray box(Rect r) {
        JSONArray a = new JSONArray();
        if (r != null) a.put(r.left).put(r.top).put(r.right).put(r.bottom);
        return a;
    }
}
