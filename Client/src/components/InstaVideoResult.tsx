import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDuration } from '../utils';
import { getInstagramProxyUrl } from '../api';
import {
  Download,
  Play,
  Image,
  Eye,
  Heart,
  MessageCircle,
  Clock,
  CheckCircle,
  User,
  Calendar,
  Video,
  Camera
} from 'lucide-react';

interface InstagramContent {
  id: string;
  shortcode: string;
  type: 'post' | 'reel' | 'story' | 'highlight';
  is_video: boolean;
  video_url?: string;
  display_url: string;
  thumbnail_url: string;
  caption?: string;
  owner: {
    id: string;
    username: string;
    full_name: string;
    profile_pic_url: string;
    is_verified: boolean;
  };
  dimensions?: { height: number; width: number };
  video_duration?: number;
  has_audio?: boolean;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  taken_at_timestamp?: number;
  product_type?: string;
}

interface InstaVideoResultProps {
  post: InstagramContent | null;
  loading: boolean;
  error: string;
  onDownload: (type: 'video' | 'image') => void;
}

const InstaVideoResult: React.FC<InstaVideoResultProps> = ({
  post,
  loading,
  error,
  onDownload
}) => {
  if (loading) {
    return (
      <Card className="w-full max-w-2xl mx-auto">
        <CardHeader>
          <div className="flex items-center space-x-4">
            <Skeleton className="h-12 w-12 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-[200px]" />
              <Skeleton className="h-4 w-[150px]" />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full rounded-lg mb-4" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
          <div className="flex gap-2 mt-4">
            <Skeleton className="h-10 w-32" />
            <Skeleton className="h-10 w-32" />
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="w-full border-red-200 bg-red-50">
        <CardContent className="p-6">
          <div className="flex items-center space-x-2 text-red-700">
            <span className="font-medium">Error:</span>
            <span>{error}</span>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!post) {
    return null;
  }

  const formatDate = (timestamp: number) => {
    return new Date(timestamp * 1000).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const getContentTypeIcon = (type: string) => {
    switch (type) {
      case 'reel':
        return <Video className="h-4 w-4" />;
      case 'story':
        return <Camera className="h-4 w-4" />;
      case 'highlight':
        return <Play className="h-4 w-4" />;
      default:
        return <Image className="h-4 w-4" />;
    }
  };

  const getContentTypeColor = (type: string) => {
    switch (type) {
      case 'reel':
        return 'bg-purple-100 text-purple-800 hover:bg-purple-200';
      case 'story':
        return 'bg-pink-100 text-pink-800 hover:bg-pink-200';
      case 'highlight':
        return 'bg-orange-100 text-orange-800 hover:bg-orange-200';
      default:
        return 'bg-blue-100 text-blue-800 hover:bg-blue-200';
    }
  };

  return (
    <Card className="w-full max-w-2xl mx-auto shadow-lg">
      <CardHeader className="p-4 sm:p-6">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar className="h-10 w-10 sm:h-12 sm:w-12 shrink-0">
              <AvatarImage src={post.owner.profile_pic_url} alt={post.owner.username} />
              <AvatarFallback>
                <User className="h-5 w-5" />
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-1.5 text-base sm:text-lg min-w-0">
                <span className="truncate">{post.owner.full_name || post.owner.username}</span>
                {post.owner.is_verified && (
                  <CheckCircle className="h-4 w-4 text-blue-500 shrink-0" aria-label="Verified account" />
                )}
              </CardTitle>
              <CardDescription className="truncate">@{post.owner.username}</CardDescription>
            </div>
          </div>
          <Badge variant="secondary" className={`${getContentTypeColor(post.type)} shrink-0 whitespace-nowrap`}>
            {getContentTypeIcon(post.type)}
            <span className="ml-1 capitalize">{post.type}</span>
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6 pt-0 sm:pt-0 space-y-4">
        <div className="relative flex justify-center rounded-lg overflow-hidden bg-gray-100">
          {post.is_video && post.video_url ? (
            <div className="relative inline-flex justify-center">
              <video
                controls
                playsInline
                preload="metadata"
                poster={post.thumbnail_url ? getInstagramProxyUrl(post.thumbnail_url) : undefined}
                src={getInstagramProxyUrl(post.video_url)}
                className="w-auto max-w-full max-h-[420px] h-auto rounded-lg bg-black"
              />
              {post.video_duration && (
                <Badge variant="secondary" className="absolute top-2 right-2 bg-black bg-opacity-70 text-white">
                  <Clock className="h-3 w-3 mr-1" />
                  {formatDuration(post.video_duration)}
                </Badge>
              )}
            </div>
          ) : (
            <img
              src={post.display_url ? getInstagramProxyUrl(post.display_url) : ''}
              alt="Instagram post"
              className="w-auto max-w-full max-h-[420px] h-auto rounded-lg object-contain"
            />
          )}
        </div>

        {post.caption && (
          <div className="space-y-2">
            <p className="text-sm text-gray-700 line-clamp-3">
              {post.caption}
            </p>
          </div>
        )}

        <Separator />

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {post.like_count !== undefined && (
              <div className="flex items-center gap-1" title={`${post.like_count.toLocaleString()} likes`}>
                <Heart className="h-4 w-4 shrink-0" />
                <span>{post.like_count.toLocaleString()}</span>
              </div>
            )}
            {post.comment_count !== undefined && (
              <div className="flex items-center gap-1" title={`${post.comment_count.toLocaleString()} comments`}>
                <MessageCircle className="h-4 w-4 shrink-0" />
                <span>{post.comment_count.toLocaleString()}</span>
              </div>
            )}
            {post.view_count !== undefined && (
              <div className="flex items-center gap-1" title={`${post.view_count.toLocaleString()} views`}>
                <Eye className="h-4 w-4 shrink-0" />
                <span>{post.view_count.toLocaleString()}</span>
              </div>
            )}
          </div>
          {post.taken_at_timestamp && (
            <div className="flex items-center gap-1 shrink-0">
              <Calendar className="h-4 w-4 shrink-0" />
              <span>{formatDate(post.taken_at_timestamp)}</span>
            </div>
          )}
        </div>

        <Separator />

        <div className={`grid gap-3 ${post.is_video && post.video_url ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
          {post.is_video && post.video_url && (
            <Button
              onClick={() => onDownload('video')}
              className="w-full min-w-0 min-h-[44px]"
              size="lg"
            >
              <Download className="h-4 w-4 mr-2 shrink-0" />
              <span className="truncate">Download Video</span>
            </Button>
          )}
          <Button
            onClick={() => onDownload('image')}
            variant={post.is_video ? "outline" : "default"}
            className="w-full min-w-0 min-h-[44px]"
            size="lg"
          >
            <Download className="h-4 w-4 mr-2 shrink-0" />
            <span className="truncate">Download Image</span>
          </Button>
        </div>
        <div className="text-xs text-gray-500 space-y-1">
          {post.dimensions && (
            <div>Dimensions: {post.dimensions.width} × {post.dimensions.height}</div>
          )}
          {post.has_audio !== undefined && (
            <div>Audio: {post.has_audio ? 'Yes' : 'No'}</div>
          )}
          <div>Content ID: {post.shortcode}</div>
        </div>
      </CardContent>
    </Card>
  );
};

export default InstaVideoResult;
