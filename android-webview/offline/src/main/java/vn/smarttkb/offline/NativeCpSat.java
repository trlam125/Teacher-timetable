package vn.smarttkb.offline;

import android.util.Base64;

/** Binary protobuf boundary: Python and native C++ do not share C++ objects. */
public final class NativeCpSat {
    static { System.loadLibrary("smarttkb_cpsat"); }
    public static void ensureLoaded() {
        if (!version().equals("9.12.4544")) throw new IllegalStateException("Unexpected native OR-Tools version: " + version());
    }
    public static native String version();
    public static native long create();
    public static native void cancel(long handle);
    public static native void release(long handle);
    private static native byte[] solveBytes(long handle, byte[] model, byte[] parameters);
    public static String solve(long handle, String model, String parameters) {
        return Base64.encodeToString(solveBytes(handle, Base64.decode(model, Base64.NO_WRAP),
                Base64.decode(parameters, Base64.NO_WRAP)), Base64.NO_WRAP);
    }
    private NativeCpSat() { }
}
