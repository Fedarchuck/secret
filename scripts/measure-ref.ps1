Add-Type -AssemblyName System.Drawing
$code = @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class RefMeasure {
  public static byte[] Px; public static int W, H, Stride;

  public static void Load(string path) {
    Bitmap bmp = new Bitmap(path);
    W = bmp.Width; H = bmp.Height;
    BitmapData d = bmp.LockBits(new Rectangle(0,0,W,H), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    Stride = d.Stride;
    Px = new byte[Stride * H];
    Marshal.Copy(d.Scan0, Px, 0, Px.Length);
    bmp.UnlockBits(d); bmp.Dispose();
  }

  public static int[] Get(int x, int y) {
    int i = y * Stride + x * 4;
    return new int[] { Px[i+2], Px[i+1], Px[i], Px[i+3] };
  }

  // luminance
  public static double L(int x, int y) {
    int[] c = Get(x,y);
    return 0.299*c[0] + 0.587*c[1] + 0.114*c[2];
  }

  public static double A(int x, int y) { return Get(x,y)[3]; }

  public static string Diagonal() {
    string s = "";
    for (int y = 0; y < H; y += 50) {
      int found = -1;
      for (int x = W - 2; x > 0; x--) {
        if (L(x,y) > 150 && L(Math.Min(W-1, x+25), y) < 90) { found = x; break; }
      }
      s += y + ":" + found + "\n";
    }
    return s;
  }

  // bbox of pixels matching predicate kind within rect
  public static string BBox(int x0,int y0,int x1,int y1,string kind,double thr) {
    int minx=int.MaxValue,miny=int.MaxValue,maxx=-1,maxy=-1; long cnt=0;
    for (int y=y0;y<y1;y++) for (int x=x0;x<x1;x++) {
      double l = L(x,y); bool m=false;
      if (kind=="dark") m = l < thr;
      else if (kind=="light") m = l > thr;
      else if (kind=="alpha") m = A(x,y) > thr;
      if (m) { cnt++; if(x<minx)minx=x; if(x>maxx)maxx=x; if(y<miny)miny=y; if(y>maxy)maxy=y; }
    }
    return "x:"+minx+".."+maxx+" y:"+miny+".."+maxy+" count:"+cnt;
  }

  // rows histogram: for each row in range, count matching pixels; print bands
  public static string Bands(int x0,int y0,int x1,int y1,string kind,double thr,int minCount) {
    string s=""; bool inb=false; int start=0;
    for (int y=y0;y<y1;y++) {
      int c=0;
      for (int x=x0;x<x1;x++) {
        double l=L(x,y); bool m = kind=="dark" ? l<thr : l>thr;
        if (m) c++;
      }
      if (c>=minCount && !inb) { inb=true; start=y; }
      else if (c<minCount && inb) { inb=false; s += start+"-"+(y-1)+" (h="+(y-start)+")\n"; }
    }
    if (inb) s += start+"-"+(y1-1)+"\n";
    return s;
  }

  public static string Sample(int x,int y) {
    int[] c = Get(x,y);
    return "("+x+","+y+") rgb("+c[0]+","+c[1]+","+c[2]+") a="+c[3]+" hex=#"+c[0].ToString("X2")+c[1].ToString("X2")+c[2].ToString("X2");
  }

  public static string Darkest(int x0,int y0,int x1,int y1) {
    double best = 1e9; int bx=0, by=0;
    for (int y=y0;y<y1;y++) for (int x=x0;x<x1;x++) {
      double l = L(x,y);
      if (l < best) { best = l; bx=x; by=y; }
    }
    return Sample(bx,by);
  }

  public static string Cols(int x0,int y0,int x1,int y1,string kind,double thr,int minCount) {
    string s=""; bool inb=false; int start=0;
    for (int x=x0;x<x1;x++) {
      int c=0;
      for (int y=y0;y<y1;y++) {
        double l=L(x,y); bool m = kind=="dark" ? l<thr : l>thr;
        if (m) c++;
      }
      if (c>=minCount && !inb) { inb=true; start=x; }
      else if (c<minCount && inb) { inb=false; s += start+"-"+(x-1)+" (w="+(x-start)+")\n"; }
    }
    if (inb) s += start+"-"+(x1-1)+"\n";
    return s;
  }
}
"@
Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing
