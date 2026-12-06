param([int]$RateK = 2160, [string]$Name = 'hour1-1080')
$ErrorActionPreference = 'Stop'
$video = 'testsrc2=size=320x180:rate=25,pad=1920:1080:0:0,drawtext=fontfile=fixture.ttf:text=%{n}:fontsize=32:fontcolor=white:box=1:boxcolor=black:x=8:y=8'
$audio = 'aevalsrc=0.04*sin(2*PI*400*t)+0.4*sin(2*PI*1200*t)*(between(t\,1389.76\,1389.84)+between(t\,1391\,1391.08)+between(t\,1400.24\,1400.32)):s=48000'
ffmpeg -nostdin -n -loglevel warning -f lavfi -i $video -f lavfi -i $audio -t 3600 -c:v libx264 -preset ultrafast -threads 4 -pix_fmt yuv420p -g 128 -bf 2 -b:v "${RateK}k" -minrate "${RateK}k" -maxrate "${RateK}k" -bufsize "${RateK}k" -x264-params 'nal-hrd=cbr:force-cfr=1:scenecut=0:open-gop=0' -c:a aac -b:a 64k -movflags +faststart "$Name.mp4"
if ($LASTEXITCODE) {throw 'Fixture encode failed'}

