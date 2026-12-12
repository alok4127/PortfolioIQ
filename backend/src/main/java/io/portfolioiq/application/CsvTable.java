package io.portfolioiq.application;
import java.util.*;
import java.nio.charset.StandardCharsets;
public class CsvTable {
 public static List<List<String>> parse(String text){
  if(text==null||text.getBytes(StandardCharsets.UTF_8).length>262144||text.indexOf('\uFFFD')>=0||text.indexOf(0)>=0)throw new IllegalArgumentException("Supply a UTF-8 CSV up to 256 KiB");
  text=text.replaceFirst("^\uFEFF","").replace("\r\n","\n").replace('\r','\n');
  var lines=new ArrayList<List<String>>();var row=new ArrayList<String>();var field=new StringBuilder();boolean quoted=false,closed=false;
  for(int i=0;i<text.length();i++){char c=text.charAt(i);
   if(quoted){if(c=='"'){if(i+1<text.length()&&text.charAt(i+1)=='"'){field.append('"');i++;}else{quoted=false;closed=true;}}else field.append(c);continue;}
   if(c==','||c=='\n'){row.add(field.toString().trim());field.setLength(0);closed=false;if(c=='\n'){lines.add(row);row=new ArrayList<>();}}
   else if(c=='"'&&field.isEmpty()&&!closed)quoted=true;
   else if(closed||c=='"')throw new IllegalArgumentException("Invalid CSV quoting");else field.append(c);
  }
  if(quoted)throw new IllegalArgumentException("Unclosed quoted field");
  if(!row.isEmpty()||!field.isEmpty()||closed){row.add(field.toString().trim());lines.add(row);}
  if(lines.size()<2||lines.size()>1001)throw new IllegalArgumentException("Supply a header and 1–1000 data rows");
  var headers=lines.getFirst();if(headers.size()>32||headers.contains("")||new HashSet<>(headers).size()!=headers.size())throw new IllegalArgumentException("Use up to 32 unique non-empty headers");return lines;
 }
}
