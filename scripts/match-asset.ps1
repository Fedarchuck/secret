Add-Type -AssemblyName System.Drawing
$code = @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class Img {
  public byte[] Px; public int W, H, Stride;
  public Img(string path) {
    Bitmap bmp = new Bitmap(path);
    W = bmp.Width; H = bmp.Height;
    BitmapData d = bmp.LockBits(new Rectangle(0,0,W,H), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    Stride = d.Stride; Px = new byte[Stride*H];
    Marshal.Copy(d.Scan0, Px, 0, Px.Length);
    bmp.UnlockBits(d); bmp.Dispose();
  }
  public int R(int x,int y){ return Px[y*Stride+x*4+2]; }
  public int G(int x,int y){ return Px[y*Stride+x*4+1]; }
  public int B(int x,int y){ return Px[y*Stride+x*4+0]; }
  public int A(int x,int y){ return Px[y*Stride+x*4+3]; }
}

public class Matcher {
  // Find scale/offset placing 'asset' (with alpha) onto 'reference'.
  // Returns best "scale left top score".
  public static string Find(string assetPath, string refPath,
      double s0, double s1, double sStep,
      int x0, int x1, int y0, int y1, int step, int sample) {
    Img a = new Img(assetPath);
    Img r = new Img(refPath);

    // collect strongly-opaque sample points from asset
    System.Collections.Generic.List<int> sx = new System.Collections.Generic.List<int>();
    System.Collections.Generic.List<int> sy = new System.Collections.Generic.List<int>();
    for (int y=0;y<a.H;y+=sample) for (int x=0;x<a.W;x+=sample) {
      if (a.A(x,y) > 120) { sx.Add(x); sy.Add(y); }
    }
    int n = sx.Count;
    double best = double.MaxValue; double bs=0; int bx=0, by=0;
    for (double s=s0; s<=s1+1e-9; s+=sStep) {
      for (int ox=x0; ox<=x1; ox+=step) {
        for (int oy=y0; oy<=y1; oy+=step) {
          double sum=0; int cnt=0;
          for (int i=0;i<n;i++) {
            int rx = (int)(ox + sx[i]*s);
            int ry = (int)(oy + sy[i]*s);
            if (rx<0||ry<0||rx>=r.W||ry>=r.H) { sum += 400; cnt++; continue; }
            double d = Math.Abs(a.R(sx[i],sy[i]) - r.R(rx,ry))
                     + Math.Abs(a.G(sx[i],sy[i]) - r.G(rx,ry))
                     + Math.Abs(a.B(sx[i],sy[i]) - r.B(rx,ry));
            sum += d; cnt++;
          }
          double sc = sum/cnt;
          if (sc < best) { best=sc; bs=s; bx=ox; by=oy; }
        }
      }
    }
    return bs.ToString("0.0000") + " " + bx + " " + by + " score=" + best.ToString("0.00")
      + " -> displayed " + (a.W*bs).ToString("0.0") + "x" + (a.H*bs).ToString("0.0");
  }
}
"@
Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing
